import "server-only"
import { and, desc, eq, exists, isNull, ne } from "drizzle-orm"

import { db, oauthGrants, userSessions } from "@/lib/db"
import { revokeGrants } from "@/lib/oauth/grants"
import { APP_DEVICE_PREFIX } from "@/lib/auth/device"
import type { ServiceCtx } from "./context"

export type DeviceSession = {
  id: string
  deviceLabel: string
  locationLabel: string
  createdAt: string
  lastSeenAt: string
  /** Sepet uygulamasından açılmış oturum. */
  app: boolean
}

// Uygulama satırı, User-Agent tanınmasa da tarayıcı satırından ayırt edilsin.
function appAwareLabel(label: string | null, app: boolean): string {
  if (!app) return label ?? "Bilinmeyen cihaz"
  if (label?.startsWith(APP_DEVICE_PREFIX)) return label
  return label ? `${APP_DEVICE_PREFIX} · ${label}` : APP_DEVICE_PREFIX
}

/** Kapatılmamış cihaz oturumları; "şu anki oturum"u çağıran işaretler. */
export async function listSessions(ctx: ServiceCtx): Promise<DeviceSession[]> {
  const rows = await db
    .select({
      id: userSessions.id,
      deviceLabel: userSessions.deviceLabel,
      locationLabel: userSessions.locationLabel,
      createdAt: userSessions.createdAt,
      lastSeenAt: userSessions.lastSeenAt,
      app: exists(
        db
          .select({ id: oauthGrants.id })
          .from(oauthGrants)
          .where(eq(oauthGrants.sessionId, userSessions.id)),
      ),
    })
    .from(userSessions)
    .where(and(eq(userSessions.userId, ctx.userId), isNull(userSessions.revokedAt)))
    .orderBy(desc(userSessions.lastSeenAt))
  return rows.map((r) => ({
    id: r.id,
    deviceLabel: appAwareLabel(r.deviceLabel, Boolean(r.app)),
    locationLabel: r.locationLabel ?? "Bilinmiyor",
    createdAt: r.createdAt.toISOString(),
    lastSeenAt: r.lastSeenAt.toISOString(),
    app: Boolean(r.app),
  }))
}

/** Oturumu kapatır; uygulama oturumuysa izni de düşer (sonraki istek 401). */
export async function revokeSession(ctx: ServiceCtx, id: string): Promise<boolean> {
  const rows = await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(userSessions.id, id), eq(userSessions.userId, ctx.userId)))
    .returning({ id: userSessions.id })
  if (rows.length === 0) return false
  await revokeGrants(ctx.userId, { sessionIds: [id] }, "session_revoked")
  return true
}

export async function revokeAllSessions(
  ctx: ServiceCtx,
  opts: { exceptId?: string | null } = {},
): Promise<void> {
  const rows = await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(userSessions.userId, ctx.userId),
        isNull(userSessions.revokedAt),
        opts.exceptId ? ne(userSessions.id, opts.exceptId) : undefined,
      ),
    )
    .returning({ id: userSessions.id })
  await revokeGrants(ctx.userId, { sessionIds: rows.map((r) => r.id) }, "session_revoked")
}
