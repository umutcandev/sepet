import "server-only"
import { and, count, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm"

import { db, mcpCallLogs, oauthGrants, oauthTokens, userSessions } from "@/lib/db"
import { redis } from "@/lib/redis"
import { getQuotaContext } from "@/lib/usage/usage"
import { periodStartOf } from "@/lib/usage/period"
import { brandForRedirects } from "@/lib/mcp/client-brands"
import { resolveClient } from "./clients"
import { MAX_ACTIVE_GRANTS, type Scope } from "./config"
import { ACCESS_CACHE_PREFIX } from "./access"

export { ACCESS_CACHE_PREFIX }

export type RevokeReason =
  | "user"
  | "mcp_tool"
  | "account_archived"
  | "password_reset"
  | "sessions_revoked"
  | "refresh_reuse"
  | "expired"
  | "session_revoked"
  | "signed_out"


// Uygulama girişlerinin izni bir cihaz oturumuna bağlıdır; MCP izinlerinde sessionId boş.
const mcpOnly = isNull(oauthGrants.sessionId)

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
        mcpOnly,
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

  if ((await countActiveGrants(input.userId)) >= MAX_ACTIVE_GRANTS) {
    return { ok: false, error: "grant_limit" }
  }

  const [row] = await db
    .insert(oauthGrants)
    .values(input)
    .returning({ id: oauthGrants.id })
  return { ok: true, grantId: row.id }
}

/** Yalnız MCP izinleri; uygulama girişleri sınıra sayılmaz. */
export async function countActiveGrants(userId: string): Promise<number> {
  const [{ n }] = await db
    .select({ n: count() })
    .from(oauthGrants)
    .where(and(eq(oauthGrants.userId, userId), isNull(oauthGrants.revokedAt), mcpOnly))
  return n
}

/** Uygulama girişi: her token değişiminde yeni cihaz oturumu + ona bağlı izin. */
export async function createSessionGrant(input: {
  userId: string
  clientId: string
  clientName: string
  scopes: Scope[]
  resource: string
  /** Yetkilendiren web oturumunun geçiş anahtarı; silinince bu oturum da CASCADE ile gider. */
  passkeyId: string | null
  device: {
    userAgent: string | null
    deviceLabel: string | null
    ip: string | null
    locationLabel: string | null
  }
}): Promise<{ grantId: string; sessionId: string }> {
  const [session] = await db
    .insert(userSessions)
    .values({ userId: input.userId, passkeyId: input.passkeyId, ...input.device })
    .returning({ id: userSessions.id })
  if (!session) throw new Error("user_session insert returned no row")
  try {
    const [grant] = await db
      .insert(oauthGrants)
      .values({
        userId: input.userId,
        clientId: input.clientId,
        clientName: input.clientName,
        scopes: input.scopes,
        resource: input.resource,
        sessionId: session.id,
      })
      .returning({ id: oauthGrants.id })
    if (!grant) throw new Error("oauth_grant insert returned no row")
    return { grantId: grant.id, sessionId: session.id }
  } catch (err) {
    await deleteSessionGrant(session.id)
    throw err
  }
}

/** Neon HTTP'de transaction yok: yarım kalan girişin oturumu silinir, izin ve token'lar CASCADE ile gider. */
export async function deleteSessionGrant(sessionId: string): Promise<void> {
  await db
    .delete(userSessions)
    .where(eq(userSessions.id, sessionId))
    .catch(() => {})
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

export type GrantSelector =
  | string[]
  | "all"
  /** Yalnız MCP bağlantıları (Bağlı uygulamalar → tümünü kaldır). */
  | "mcp"
  | { mcpIds: string[] }
  | { sessionIds: string[] }

function grantFilter(userId: string, sel: GrantSelector) {
  const base = and(eq(oauthGrants.userId, userId), isNull(oauthGrants.revokedAt))
  if (sel === "all") return base
  if (sel === "mcp") return and(base, mcpOnly)
  if (Array.isArray(sel)) return and(base, inArray(oauthGrants.id, sel))
  if ("mcpIds" in sel) return and(base, mcpOnly, inArray(oauthGrants.id, sel.mcpIds))
  return and(base, inArray(oauthGrants.sessionId, sel.sessionIds))
}

function isEmptySelector(sel: GrantSelector): boolean {
  if (Array.isArray(sel)) return sel.length === 0
  if (typeof sel === "string") return false
  return ("mcpIds" in sel ? sel.mcpIds : sel.sessionIds).length === 0
}

/** İzni kapatır, token'larını siler ve bağlı cihaz oturumunu kapatır; önbellek anında temizlenir. */
export async function revokeGrants(
  userId: string,
  grantIds: GrantSelector,
  reason: RevokeReason,
): Promise<number> {
  if (isEmptySelector(grantIds)) return 0
  const revoked = await db
    .update(oauthGrants)
    .set({ revokedAt: new Date(), revokedReason: reason })
    .where(grantFilter(userId, grantIds))
    .returning({ id: oauthGrants.id, sessionId: oauthGrants.sessionId })
  for (const { id } of revoked) {
    await clearAccessCache(id)
    await db.delete(oauthTokens).where(eq(oauthTokens.grantId, id))
  }
  const sessionIds = revoked.flatMap((r) => (r.sessionId ? [r.sessionId] : []))
  if (sessionIds.length > 0) {
    await db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(inArray(userSessions.id, sessionIds), isNull(userSessions.revokedAt)))
  }
  return revoked.length
}

export type ConnectedApp = {
  id: string
  clientName: string
  /** Dönüş adresinden tanınan marka (client-brands slug'ı); yoksa null. */
  brand: string | null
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
    .where(and(eq(oauthGrants.userId, userId), isNull(oauthGrants.revokedAt), mcpOnly))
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
  const brands = await Promise.all(
    rows.map(async (r) => {
      const client = await resolveClient(r.clientId).catch(() => null)
      return client ? (brandForRedirects(r.clientName, client.redirectUris)?.slug ?? null) : null
    }),
  )

  return rows.map((r, i) => ({
    id: r.id,
    clientName: r.clientName,
    brand: brands[i],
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
