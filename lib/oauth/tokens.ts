import "server-only"
import { randomBytes, randomUUID } from "node:crypto"
import { after } from "next/server"
import { and, eq, gt, isNull, lt } from "drizzle-orm"

import { db, oauthGrants, oauthTokens, userSessions, users } from "@/lib/db"
import { redis } from "@/lib/redis"
import { hashSecret } from "@/lib/auth/codes"
import {
  ACCESS_TOKEN_TTL_S,
  MCP_RESOURCE,
  REFRESH_TOKEN_TTL_S,
  type Scope,
} from "./config"
import { revokeGrants, touchGrant } from "./grants"
import {
  ACCESS_CACHE_PREFIX,
  ACCESS_PREFIX,
  acceptAccess,
  lookupAccess,
  type AccessContext,
} from "./access"

export type { AccessContext } from "./access"

// Opak token'lar: yalnız HMAC'i saklanır. Erişim token'ı 1 saat, yenileme
// token'ı 60 gün ve her kullanımda döner; eski yenileme token'ı yeniden
// gelirse (çalıntı) izin tümden kapatılır.

const REFRESH_PREFIX = "sp_rt_"
const REUSE_GRACE_MS = 30_000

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

// Oturum Ayarlar'dan kapatılmış ya da (geçiş anahtarı silinince) satırı silinmiş olabilir.
async function sessionAlive(sessionId: string): Promise<boolean> {
  const [row] = await db
    .select({ revokedAt: userSessions.revokedAt })
    .from(userSessions)
    .where(eq(userSessions.id, sessionId))
    .limit(1)
  return Boolean(row && !row.revokedAt)
}

/** Kaynak ayrımı: MCP token'ı uygulama API'sinde, uygulama token'ı MCP'de geçmez. */
export async function verifyAccessToken(
  token: string,
  expectedResource: string = MCP_RESOURCE,
): Promise<AccessContext | null> {
  const found = await lookupAccess(token)
  if (!found || !acceptAccess(found.ctx, expectedResource, true)) return null
  const { ctx } = found
  // Önbellekten gelen token'da da: oturum bu arada kapatılmış ya da silinmiş olabilir.
  if (ctx.sessionId && !found.fromDb) {
    if (!acceptAccess(ctx, expectedResource, await sessionAlive(ctx.sessionId))) {
      await redis.del(ACCESS_CACHE_PREFIX + hashSecret(token)).catch(() => {})
      return null
    }
  }
  after(() => touchGrant(ctx.grantId))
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
      userId: oauthGrants.userId,
      clientId: oauthGrants.clientId,
      scopes: oauthGrants.scopes,
      archivedAt: users.archivedAt,
      sessionId: oauthGrants.sessionId,
      sessionRevokedAt: userSessions.revokedAt,
    })
    .from(oauthGrants)
    .innerJoin(users, eq(users.id, oauthGrants.userId))
    .leftJoin(userSessions, eq(userSessions.id, oauthGrants.sessionId))
    .where(and(eq(oauthGrants.id, claimed.grantId), isNull(oauthGrants.revokedAt)))
    .limit(1)
  if (!grant || grant.clientId !== clientId || grant.archivedAt) {
    return { ok: false, error: "invalid_grant" }
  }
  // Web'den (şifre değişikliği, bağlı hesap kaldırma…) kapatılan oturum: izin de düşer.
  if (grant.sessionId && grant.sessionRevokedAt) {
    await revokeGrants(grant.userId, [claimed.grantId], "session_revoked")
    return { ok: false, error: "invalid_grant" }
  }

  try {
    const tokens = await issueTokens({
      grantId: claimed.grantId,
      scopes: grant.scopes as Scope[],
      familyId: claimed.familyId,
    })
    if (grant.sessionId) {
      await db
        .update(userSessions)
        .set({ lastSeenAt: new Date() })
        .where(eq(userSessions.id, grant.sessionId))
        .catch(() => {})
    }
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
    .select({
      kind: oauthTokens.kind,
      familyId: oauthTokens.familyId,
      grantId: oauthTokens.grantId,
      userId: oauthGrants.userId,
      sessionId: oauthGrants.sessionId,
    })
    .from(oauthTokens)
    .innerJoin(oauthGrants, eq(oauthGrants.id, oauthTokens.grantId))
    .where(and(eq(oauthTokens.tokenHash, hash), eq(oauthGrants.clientId, clientId)))
    .limit(1)
  if (!row) return
  // Uygulamadan çıkış: izin ve cihaz oturumu birlikte kapanır.
  if (row.sessionId) {
    await revokeGrants(row.userId, [row.grantId], "signed_out")
    return
  }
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
