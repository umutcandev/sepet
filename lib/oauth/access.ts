import "server-only"
import { and, eq, gt, isNull } from "drizzle-orm"

import { db, oauthGrants, oauthTokens, userSessions, users } from "@/lib/db"
import { redis } from "@/lib/redis"
import { hashSecret } from "@/lib/auth/codes"
import type { Scope } from "./config"

// Proxy de kullanır: izin/kullanım modüllerini çekmez.

export const ACCESS_PREFIX = "sp_at_"
export const ACCESS_CACHE_PREFIX = "oauth:at:"
const CACHE_TTL_S = 60

export type AccessContext = {
  userId: string
  grantId: string
  clientId: string
  clientName: string
  scopes: Scope[]
  expiresAt: number
  resource: string
  /** Uygulama girişinin cihaz oturumu; MCP'de null. */
  sessionId: string | null
}

/** Kaynak birebir tutmalı; uygulama token'ında cihaz oturumu açık olmalı. */
export function acceptAccess(
  ctx: Pick<AccessContext, "resource" | "sessionId">,
  expectedResource: string,
  sessionOpen: boolean,
): boolean {
  if (ctx.resource !== expectedResource) return false
  return !ctx.sessionId || sessionOpen
}

export type AccessLookup = { ctx: AccessContext; fromDb: boolean }

export async function lookupAccess(token: string): Promise<AccessLookup | null> {
  if (!token.startsWith(ACCESS_PREFIX) || token.length > 128) return null
  const hash = hashSecret(token)
  const cacheKey = ACCESS_CACHE_PREFIX + hash

  const cached = await redis.get<AccessContext>(cacheKey).catch(() => null)
  // Eski biçimli önbellek kaydı (resource'suz) yok sayılır.
  if (cached?.resource && cached.expiresAt * 1000 > Date.now()) {
    return { ctx: { ...cached, sessionId: cached.sessionId ?? null }, fromDb: false }
  }

  const [row] = await db
    .select({
      grantId: oauthGrants.id,
      userId: oauthGrants.userId,
      clientId: oauthGrants.clientId,
      clientName: oauthGrants.clientName,
      scopes: oauthGrants.scopes,
      resource: oauthGrants.resource,
      sessionId: oauthGrants.sessionId,
      sessionRevokedAt: userSessions.revokedAt,
      expiresAt: oauthTokens.expiresAt,
    })
    .from(oauthTokens)
    .innerJoin(oauthGrants, eq(oauthGrants.id, oauthTokens.grantId))
    .innerJoin(users, eq(users.id, oauthGrants.userId))
    .leftJoin(userSessions, eq(userSessions.id, oauthGrants.sessionId))
    .where(
      and(
        eq(oauthTokens.tokenHash, hash),
        eq(oauthTokens.kind, "access"),
        gt(oauthTokens.expiresAt, new Date()),
        isNull(oauthGrants.revokedAt),
        isNull(users.archivedAt),
      ),
    )
    .limit(1)
  if (!row || (row.sessionId && row.sessionRevokedAt)) return null

  const ctx: AccessContext = {
    userId: row.userId,
    grantId: row.grantId,
    clientId: row.clientId,
    clientName: row.clientName,
    scopes: row.scopes as Scope[],
    expiresAt: Math.floor(row.expiresAt.getTime() / 1000),
    resource: row.resource,
    sessionId: row.sessionId,
  }
  await redis.set(cacheKey, ctx, { ex: CACHE_TTL_S }).catch(() => {})
  return { ctx, fromDb: true }
}

export async function cachedAccessUserId(
  token: string,
  expectedResource: string,
): Promise<string | null> {
  if (!token.startsWith(ACCESS_PREFIX) || token.length > 128) return null
  const cached = await redis
    .get<AccessContext>(ACCESS_CACHE_PREFIX + hashSecret(token))
    .catch(() => null)
  return cached?.resource === expectedResource && cached.expiresAt * 1000 > Date.now()
    ? cached.userId
    : null
}

export function looksLikeAccessToken(token: string): boolean {
  return token.startsWith(ACCESS_PREFIX) && token.length <= 128
}

/** Yalnız hız sınırı anahtarı için (proxy): oturum kontrolü yok, asıl doğrulama route'ta. */
export async function accessUserId(token: string, expectedResource: string): Promise<string | null> {
  const found = await lookupAccess(token)
  return found && found.ctx.resource === expectedResource ? found.ctx.userId : null
}
