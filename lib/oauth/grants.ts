import "server-only"
import { and, count, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm"

import { db, mcpCallLogs, oauthGrants, oauthTokens } from "@/lib/db"
import { redis } from "@/lib/redis"
import { getQuotaContext } from "@/lib/usage/usage"
import { periodStartOf } from "@/lib/usage/period"
import { MAX_ACTIVE_GRANTS, type Scope } from "./config"

export type RevokeReason =
  | "user"
  | "mcp_tool"
  | "account_archived"
  | "password_reset"
  | "sessions_revoked"
  | "refresh_reuse"
  | "expired"

export const ACCESS_CACHE_PREFIX = "oauth:at:"

/** Aynı istemciye aktif bir izin varsa günceller, yoksa açar (en fazla 10). */
export async function upsertGrant(input: {
  userId: string
  clientId: string
  clientName: string
  scopes: Scope[]
  resource: string
}): Promise<{ ok: true; grantId: string } | { ok: false; error: "grant_limit" }> {
  const [existing] = await db
    .select({ id: oauthGrants.id })
    .from(oauthGrants)
    .where(
      and(
        eq(oauthGrants.userId, input.userId),
        eq(oauthGrants.clientId, input.clientId),
        isNull(oauthGrants.revokedAt),
      ),
    )
    .limit(1)
  if (existing) {
    await db
      .update(oauthGrants)
      .set({ scopes: input.scopes, clientName: input.clientName, resource: input.resource })
      .where(eq(oauthGrants.id, existing.id))
    await clearAccessCache(existing.id)
    return { ok: true, grantId: existing.id }
  }

  const [{ n }] = await db
    .select({ n: count() })
    .from(oauthGrants)
    .where(and(eq(oauthGrants.userId, input.userId), isNull(oauthGrants.revokedAt)))
  if (n >= MAX_ACTIVE_GRANTS) return { ok: false, error: "grant_limit" }

  const [row] = await db
    .insert(oauthGrants)
    .values(input)
    .returning({ id: oauthGrants.id })
  return { ok: true, grantId: row.id }
}

export async function countActiveGrants(userId: string): Promise<number> {
  const [{ n }] = await db
    .select({ n: count() })
    .from(oauthGrants)
    .where(and(eq(oauthGrants.userId, userId), isNull(oauthGrants.revokedAt)))
  return n
}

async function clearAccessCache(grantId: string): Promise<void> {
  const rows = await db
    .select({ hash: oauthTokens.tokenHash })
    .from(oauthTokens)
    .where(and(eq(oauthTokens.grantId, grantId), eq(oauthTokens.kind, "access")))
  if (rows.length > 0) {
    await redis.del(...rows.map((r) => ACCESS_CACHE_PREFIX + r.hash)).catch(() => {})
  }
}

/** İzni kapatır ve tüm token'larını siler; önbellek anında temizlenir. */
export async function revokeGrants(
  userId: string,
  grantIds: string[] | "all",
  reason: RevokeReason,
): Promise<number> {
  if (grantIds !== "all" && grantIds.length === 0) return 0
  const where =
    grantIds === "all"
      ? and(eq(oauthGrants.userId, userId), isNull(oauthGrants.revokedAt))
      : and(
          eq(oauthGrants.userId, userId),
          isNull(oauthGrants.revokedAt),
          inArray(oauthGrants.id, grantIds),
        )
  const revoked = await db
    .update(oauthGrants)
    .set({ revokedAt: new Date(), revokedReason: reason })
    .where(where)
    .returning({ id: oauthGrants.id })
  for (const { id } of revoked) {
    await clearAccessCache(id)
    await db.delete(oauthTokens).where(eq(oauthTokens.grantId, id))
  }
  return revoked.length
}

export type ConnectedApp = {
  id: string
  clientName: string
  scopes: string[]
  createdAt: string
  lastUsedAt: string | null
  /** Geçerli kota dönemindeki kotalı (fiyat) çağrı sayısı. */
  monthlyLookups: number
}

export async function listConnectedApps(userId: string): Promise<ConnectedApp[]> {
  const rows = await db
    .select()
    .from(oauthGrants)
    .where(and(eq(oauthGrants.userId, userId), isNull(oauthGrants.revokedAt)))
    .orderBy(desc(oauthGrants.createdAt))
  if (rows.length === 0) return []

  // Kota penceresiyle aynı aralık: Pro'da yenileme günü, free'de takvim ayı.
  const { key } = await getQuotaContext(userId)
  const windowStart = periodStartOf(key)
  const usage = await db
    .select({
      grantId: mcpCallLogs.grantId,
      units: sql<number>`coalesce(sum(${mcpCallLogs.costUnits}), 0)::int`,
    })
    .from(mcpCallLogs)
    .where(and(eq(mcpCallLogs.userId, userId), gte(mcpCallLogs.createdAt, windowStart)))
    .groupBy(mcpCallLogs.grantId)
  const byGrant = new Map(usage.map((u) => [u.grantId, u.units]))

  return rows.map((r) => ({
    id: r.id,
    clientName: r.clientName,
    scopes: r.scopes,
    createdAt: r.createdAt.toISOString(),
    lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
    monthlyLookups: byGrant.get(r.id) ?? 0,
  }))
}

/** Son kullanım: dakikada en fazla bir yazma. */
export async function touchGrant(grantId: string): Promise<void> {
  const fresh = await redis.set(`oauth:touch:${grantId}`, 1, { ex: 60, nx: true }).catch(() => null)
  if (!fresh) return
  await db
    .update(oauthGrants)
    .set({ lastUsedAt: new Date() })
    .where(eq(oauthGrants.id, grantId))
    .catch(() => {})
}
