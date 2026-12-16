import "server-only"
import { randomBytes, randomUUID } from "node:crypto"
import { after } from "next/server"
import { and, eq, gt, isNull, lt } from "drizzle-orm"

import { db, oauthGrants, oauthTokens, users } from "@/lib/db"
import { redis } from "@/lib/redis"
import { hashSecret } from "@/lib/auth/codes"
import {
  ACCESS_TOKEN_TTL_S,
  MCP_RESOURCE,
  REFRESH_TOKEN_TTL_S,
  type Scope,
} from "./config"
import { ACCESS_CACHE_PREFIX, revokeGrants, touchGrant } from "./grants"

// Opak token'lar: yalnız HMAC'i saklanır. Erişim token'ı 1 saat, yenileme
// token'ı 60 gün ve her kullanımda döner; eski yenileme token'ı yeniden
// gelirse (çalıntı) izin tümden kapatılır.

const ACCESS_PREFIX = "sp_at_"
const REFRESH_PREFIX = "sp_rt_"
const CACHE_TTL_S = 60
const REUSE_GRACE_MS = 30_000

export type AccessContext = {
  userId: string
  grantId: string
  clientId: string
  clientName: string
  scopes: Scope[]
  expiresAt: number
}

export type TokenResponse = {
  access_token: string
  token_type: "Bearer"
  expires_in: number
  refresh_token?: string
  scope: string
}

function newToken(prefix: string): string {
  return prefix + randomBytes(32).toString("base64url")
}

export async function issueTokens(input: {
  grantId: string
  scopes: Scope[]
  familyId?: string
}): Promise<TokenResponse> {
  const now = Date.now()
  const access = newToken(ACCESS_PREFIX)
  const withRefresh = input.scopes.includes("offline_access")
  const refresh = withRefresh ? newToken(REFRESH_PREFIX) : null
  const familyId = input.familyId ?? randomUUID()

  await db.insert(oauthTokens).values([
    {
      grantId: input.grantId,
      kind: "access",
      tokenHash: hashSecret(access),
      familyId,
      expiresAt: new Date(now + ACCESS_TOKEN_TTL_S * 1000),
    },
    ...(refresh
      ? [
          {
            grantId: input.grantId,
            kind: "refresh" as const,
            tokenHash: hashSecret(refresh),
            familyId,
            expiresAt: new Date(now + REFRESH_TOKEN_TTL_S * 1000),
          },
        ]
      : []),
  ])

  return {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_TOKEN_TTL_S,
    ...(refresh ? { refresh_token: refresh } : {}),
    scope: input.scopes.join(" "),
  }
}

/** Her MCP isteğinde: izin açık, hesap arşivsiz, kaynak bu sunucu. */
export async function verifyAccessToken(token: string): Promise<AccessContext | null> {
  if (!token.startsWith(ACCESS_PREFIX) || token.length > 128) return null
  const hash = hashSecret(token)
  const cacheKey = ACCESS_CACHE_PREFIX + hash

  const cached = await redis.get<AccessContext>(cacheKey).catch(() => null)
  if (cached && cached.expiresAt * 1000 > Date.now()) return cached

  const [row] = await db
    .select({
      grantId: oauthGrants.id,
      userId: oauthGrants.userId,
      clientId: oauthGrants.clientId,
      clientName: oauthGrants.clientName,
      scopes: oauthGrants.scopes,
      resource: oauthGrants.resource,
      expiresAt: oauthTokens.expiresAt,
    })
    .from(oauthTokens)
    .innerJoin(oauthGrants, eq(oauthGrants.id, oauthTokens.grantId))
    .innerJoin(users, eq(users.id, oauthGrants.userId))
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
  if (!row || row.resource !== MCP_RESOURCE) return null

  const ctx: AccessContext = {
    userId: row.userId,
    grantId: row.grantId,
    clientId: row.clientId,
    clientName: row.clientName,
    scopes: row.scopes as Scope[],
    expiresAt: Math.floor(row.expiresAt.getTime() / 1000),
  }
  await redis.set(cacheKey, ctx, { ex: CACHE_TTL_S }).catch(() => {})
  after(() => touchGrant(row.grantId))
  return ctx
}

export type RefreshResult =
  | { ok: true; tokens: TokenResponse }
  | { ok: false; error: "invalid_grant" }

export async function rotateRefreshToken(
  refreshToken: string,
  clientId: string,
): Promise<RefreshResult> {
  if (!refreshToken.startsWith(REFRESH_PREFIX) || refreshToken.length > 128) {
    return { ok: false, error: "invalid_grant" }
  }
  const hash = hashSecret(refreshToken)

  // Tek ifadede "kullanıldı" işaretle: eşzamanlı iki yenilemeden yalnız biri kazanır.
  const [claimed] = await db
    .update(oauthTokens)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(oauthTokens.tokenHash, hash),
        eq(oauthTokens.kind, "refresh"),
        isNull(oauthTokens.usedAt),
        gt(oauthTokens.expiresAt, new Date()),
      ),
    )
    .returning({ grantId: oauthTokens.grantId, familyId: oauthTokens.familyId })

  if (!claimed) {
    // Süresi dolmuş ya da az önce kullanılmış (ağ hatasıyla yeniden denenen) token çalıntı sayılmaz.
    const [reused] = await db
      .select({ grantId: oauthTokens.grantId, userId: oauthGrants.userId })
      .from(oauthTokens)
      .innerJoin(oauthGrants, eq(oauthGrants.id, oauthTokens.grantId))
      .where(
        and(
          eq(oauthTokens.tokenHash, hash),
          eq(oauthTokens.kind, "refresh"),
          lt(oauthTokens.usedAt, new Date(Date.now() - REUSE_GRACE_MS)),
        ),
      )
      .limit(1)
    if (reused) {
      console.warn("[oauth] refresh token reuse, grant revoked", reused.grantId)
      await revokeGrants(reused.userId, [reused.grantId], "refresh_reuse")
    }
    return { ok: false, error: "invalid_grant" }
  }

  const [grant] = await db
    .select({
      clientId: oauthGrants.clientId,
      scopes: oauthGrants.scopes,
      archivedAt: users.archivedAt,
    })
    .from(oauthGrants)
    .innerJoin(users, eq(users.id, oauthGrants.userId))
    .where(and(eq(oauthGrants.id, claimed.grantId), isNull(oauthGrants.revokedAt)))
    .limit(1)
  if (!grant || grant.clientId !== clientId || grant.archivedAt) {
    return { ok: false, error: "invalid_grant" }
  }

  try {
    const tokens = await issueTokens({
      grantId: claimed.grantId,
      scopes: grant.scopes as Scope[],
      familyId: claimed.familyId,
    })
    return { ok: true, tokens }
  } catch (err) {
    // Neon HTTP'de transaction yok: yeni token yazılamadıysa eskisi yeniden kullanılabilsin.
    await db
      .update(oauthTokens)
      .set({ usedAt: null })
      .where(eq(oauthTokens.tokenHash, hash))
      .catch(() => {})
    throw err
  }
}

/** RFC 7009: bilinmeyen token da başarılı sayılır. */
export async function revokeToken(token: string, clientId: string): Promise<void> {
  if (token.length > 128) return
  const hash = hashSecret(token)
  // Başka istemcinin token'ı sessizce yok sayılır (RFC 7009).
  const [row] = await db
    .select({ kind: oauthTokens.kind, familyId: oauthTokens.familyId })
    .from(oauthTokens)
    .innerJoin(oauthGrants, eq(oauthGrants.id, oauthTokens.grantId))
    .where(and(eq(oauthTokens.tokenHash, hash), eq(oauthGrants.clientId, clientId)))
    .limit(1)
  if (!row) return
  if (row.kind === "access") {
    await redis.del(ACCESS_CACHE_PREFIX + hash).catch(() => {})
    await db.delete(oauthTokens).where(eq(oauthTokens.tokenHash, hash))
    return
  }
  // Yenileme token'ı: aynı zincirdeki her şey gider.
  const family = await db
    .select({ hash: oauthTokens.tokenHash, kind: oauthTokens.kind })
    .from(oauthTokens)
    .where(eq(oauthTokens.familyId, row.familyId))
  const access = family.filter((t) => t.kind === "access").map((t) => ACCESS_CACHE_PREFIX + t.hash)
  if (access.length > 0) await redis.del(...access).catch(() => {})
  await db.delete(oauthTokens).where(eq(oauthTokens.familyId, row.familyId))
}

/** Süresi dolmuş token satırlarını temizler (cron). */
export async function purgeExpiredTokens(): Promise<number> {
  const rows = await db
    .delete(oauthTokens)
    .where(lt(oauthTokens.expiresAt, new Date()))
    .returning({ id: oauthTokens.id })
  return rows.length
}
