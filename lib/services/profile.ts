import "server-only"
import { eq } from "drizzle-orm"
import { z } from "zod"

import { db, users } from "@/lib/db"
import type { BillingInterval } from "@/lib/polar/client"
import { getUsage, type UsageSnapshot } from "@/lib/usage/usage"
import { deleteAvatarByUrl, isOwnedAvatarUrl } from "@/lib/storage/r2"
import type { ServiceCtx } from "./context"

const nameSchema = z
  .string()
  .trim()
  .min(1, "Ad boş olamaz")
  .max(80, "Ad en fazla 80 karakter olabilir")

export async function updateProfileName(
  ctx: ServiceCtx,
  name: string,
): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  const parsed = nameSchema.safeParse(name)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz ad." }
  }
  await db.update(users).set({ name: parsed.data }).where(eq(users.id, ctx.userId))
  return { ok: true, name: parsed.data }
}

export type SubscriptionInfo = {
  plan: "free" | "pro"
  status: string | null
  interval: BillingInterval | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  hasCustomer: boolean
}

export async function getSubscription(
  ctx: ServiceCtx,
): Promise<SubscriptionInfo | null> {
  const [row] = await db
    .select({
      plan: users.plan,
      status: users.subscriptionStatus,
      interval: users.subscriptionInterval,
      currentPeriodEnd: users.subscriptionCurrentPeriodEnd,
      cancelAtPeriodEnd: users.subscriptionCancelAtPeriodEnd,
      polarCustomerId: users.polarCustomerId,
    })
    .from(users)
    .where(eq(users.id, ctx.userId))
    .limit(1)
  if (!row) return null
  return {
    plan: row.plan,
    status: row.status,
    interval: row.interval,
    currentPeriodEnd: row.currentPeriodEnd?.toISOString() ?? null,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    hasCustomer: Boolean(row.polarCustomerId),
  }
}

export async function getUsageSnapshot(ctx: ServiceCtx): Promise<UsageSnapshot> {
  return getUsage(ctx.userId)
}

/** Web ve uygulamada ortak: bir yerde bitiren diğerinde tekrar görmez. */
export async function completeOnboarding(ctx: ServiceCtx): Promise<void> {
  await db
    .update(users)
    .set({ onboardingCompletedAt: new Date() })
    .where(eq(users.id, ctx.userId))
}

/** Yalnız kendi R2 klasörü; eski nesne UPDATE'ten sonra best-effort silinir, yoksa her değişiklikte bir dosya yetim kalırdı. */
export async function setAvatar(
  ctx: ServiceCtx,
  publicUrl: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isOwnedAvatarUrl(publicUrl, ctx.userId)) {
    return { ok: false, error: "Geçersiz görsel." }
  }
  const [prev] = await db
    .select({ customImage: users.customImage })
    .from(users)
    .where(eq(users.id, ctx.userId))
    .limit(1)
  await db.update(users).set({ customImage: publicUrl }).where(eq(users.id, ctx.userId))
  if (prev?.customImage && prev.customImage !== publicUrl) {
    await deleteAvatarByUrl(prev.customImage, ctx.userId)
  }
  return { ok: true }
}

/** Özel avatarı kaldırır; görünen avatar sağlayıcı fotoğrafına döner. */
export async function resetAvatar(ctx: ServiceCtx): Promise<void> {
  const [row] = await db
    .select({ customImage: users.customImage })
    .from(users)
    .where(eq(users.id, ctx.userId))
    .limit(1)
  await db.update(users).set({ customImage: null }).where(eq(users.id, ctx.userId))
  if (row?.customImage) await deleteAvatarByUrl(row.customImage, ctx.userId)
}
