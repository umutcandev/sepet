import "server-only"
import { and, desc, eq, isNull } from "drizzle-orm"

import { db, userSessions } from "@/lib/db"
import type { ServiceCtx } from "./context"

export type DeviceSession = {
  id: string
  deviceLabel: string
  locationLabel: string
  createdAt: string
  lastSeenAt: string
}

/** Kapatılmamış cihaz oturumları; "şu anki oturum" kavramı web'de kalır. */
export async function listSessions(ctx: ServiceCtx): Promise<DeviceSession[]> {
  const rows = await db
    .select()
    .from(userSessions)
    .where(and(eq(userSessions.userId, ctx.userId), isNull(userSessions.revokedAt)))
    .orderBy(desc(userSessions.lastSeenAt))
  return rows.map((r) => ({
    id: r.id,
    deviceLabel: r.deviceLabel ?? "Bilinmeyen cihaz",
    locationLabel: r.locationLabel ?? "Bilinmiyor",
    createdAt: r.createdAt.toISOString(),
    lastSeenAt: r.lastSeenAt.toISOString(),
  }))
}

export async function revokeSession(ctx: ServiceCtx, id: string): Promise<boolean> {
  const rows = await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(userSessions.id, id), eq(userSessions.userId, ctx.userId)))
    .returning({ id: userSessions.id })
  return rows.length > 0
}

export async function revokeAllSessions(ctx: ServiceCtx): Promise<void> {
  await db
    .update(userSessions)
    .set({ revokedAt: new Date() })
    .where(eq(userSessions.userId, ctx.userId))
}
