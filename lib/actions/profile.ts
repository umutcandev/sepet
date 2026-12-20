"use server"

import { eq } from "drizzle-orm"

import { auth, signOut } from "@/auth"
import { db, users, userSessions } from "@/lib/db"
import { hasSudo } from "@/lib/auth/sudo"
import { cancelSubscriptionsAtPeriodEnd } from "@/lib/polar/account"
import { webCtx } from "@/lib/services/context"
import * as profile from "@/lib/services/profile"
import { revokeGrants } from "@/lib/oauth/grants"

/** Kullanıcının görünen tam adını günceller. */
export async function updateProfileName(
  name: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "Oturum bulunamadı." }
  const res = await profile.updateProfileName(webCtx(session.user.id), name)
  return res.ok ? { ok: true } : res
}

/** Yüklenen özel avatarı kullanıcıya bağlar (yalnızca kendi R2 klasörü). */
export async function setAvatar(
  publicUrl: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "Oturum bulunamadı." }
  return profile.setAvatar(webCtx(session.user.id), publicUrl)
}

/** Özel avatarı kaldırır → görünen avatar tekrar sağlayıcı fotoğrafına döner. */
export async function resetAvatar(): Promise<{ ok: boolean }> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false }
  await profile.resetAvatar(webCtx(session.user.id))
  return { ok: true }
}

/**
 * Hesabı arşivler (yumuşak silme): Polar aboneliğini dönem sonunda iptale
 * çeker, archivedAt'i set eder, tüm cihaz oturumlarını kapatır ve oturumu
 * sonlandırır. 14 gün içinde tekrar giriş yapılmazsa cron (purge-archived)
 * kalıcı siler; giriş yapılırsa jwt callback archivedAt'i null'lar (geri açılır).
 */
export async function archiveAccount(): Promise<
  { ok: false; code: "sudo_required" | "billing_error" } | void
> {
  const session = await auth()
  if (!session?.user?.id) return
  const uid = session.user.id

  // Hesap silme yeniden doğrulama ister (bkz. lib/auth/sudo.ts): yalnız bir
  // oturum çerezi, tüm oturumları kapatıp 14 günlük silme sürecini başlatmaya
  // yetmemeli — sahibi o süre içinde fark etmezse veriler kalıcı gider.
  if (!(await hasSudo(uid, session.sid))) {
    return { ok: false, code: "sudo_required" }
  }

  // Yenileme durdurulamazsa silme başlamaz: aksi halde giriş yapamayan
  // kullanıcıdan çekim sürerdi.
  const [row] = await db
    .select({ polarCustomerId: users.polarCustomerId })
    .from(users)
    .where(eq(users.id, uid))
    .limit(1)
  try {
    await cancelSubscriptionsAtPeriodEnd(uid, row?.polarCustomerId ?? null)
  } catch (err) {
    console.error("[archiveAccount] Polar aboneliği iptal edilemedi", err)
    return { ok: false, code: "billing_error" }
  }

  await db.update(users).set({ archivedAt: new Date() }).where(eq(users.id, uid))
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(eq(userSessions.userId, uid))
  await revokeGrants(uid, "all", "account_archived")

  await signOut({ redirectTo: "/" })
}
