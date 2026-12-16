"use server"

import { auth, signOut } from "@/auth"
import { webCtx } from "@/lib/services/context"
import * as svc from "@/lib/services/sessions"
import { revokeConnectedApps } from "@/lib/services/connected-apps"

export type SessionRow = svc.DeviceSession & { isCurrent: boolean }

/** Geçerli kullanıcının kapatılmamış (aktif) cihaz oturumlarını döner. */
export async function listSessions(): Promise<SessionRow[]> {
  const session = await auth()
  if (!session?.user?.id) return []
  const currentSid = session.sid ?? null
  const rows = await svc.listSessions(webCtx(session.user.id))
  return rows.map((r) => ({ ...r, isCurrent: r.id === currentSid }))
}

/** Tek bir cihaz oturumunu kapatır (yalnızca kullanıcının kendi oturumu). */
export async function revokeSession(id: string): Promise<{ ok: boolean }> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false }
  await svc.revokeSession(webCtx(session.user.id), id)
  return { ok: true }
}

/** Tüm cihazlardan çıkış; istenirse bağlı yapay zekâ uygulamaları da kesilir. */
export async function revokeAllSessions(
  opts: { includeApps?: boolean } = {},
): Promise<void> {
  const session = await auth()
  if (!session?.user?.id) return
  const ctx = webCtx(session.user.id)
  await svc.revokeAllSessions(ctx)
  if (opts.includeApps === true) await revokeConnectedApps(ctx, "all")
  await signOut({ redirectTo: "/" })
}
