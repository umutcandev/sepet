import { normalizeResource, type Scope } from "@/lib/oauth/config"
import { resolveClient, touchClient, verifyClientSecret } from "@/lib/oauth/clients"
import { expectedResource as resourceFor, firstPartyClient } from "@/lib/oauth/first-party"
import { createSessionGrant, deleteSessionGrant } from "@/lib/oauth/grants"
import { basicCredentials, oauthError, oauthJson, preflight, readParams } from "@/lib/oauth/http"
import { verifyPkce } from "@/lib/oauth/pkce"
import { redirectMatches } from "@/lib/oauth/redirect"
import { consumeAuthCode } from "@/lib/oauth/requests"
import { issueTokens, rotateRefreshToken } from "@/lib/oauth/tokens"
import { db, oauthGrants, users } from "@/lib/db"
import { and, eq, isNull } from "drizzle-orm"
import { oauthTokenLimiter } from "@/lib/security/rate-limit"
import { hashSecret } from "@/lib/auth/codes"
import { readRequestDeviceInfo } from "@/lib/auth/device"

export const runtime = "nodejs"

export const OPTIONS = preflight

export async function POST(req: Request) {
  const params = await readParams(req)
  const basic = basicCredentials(req)
  const clientId = basic?.id ?? params.client_id ?? ""
  const clientSecret = basic?.secret ?? params.client_secret

  const client = await resolveClient(clientId)
  if (!client) return oauthError("invalid_client", "Bilinmeyen istemci.", 401)
  if (client.authMethod === "client_secret_post") {
    if (!clientSecret || !(await verifyClientSecret(clientId, clientSecret))) {
      return oauthError("invalid_client", "İstemci doğrulanamadı.", 401)
    }
  }

  // Halka açık client_id'yi tüm kullanıcılar paylaşır; limit sunulan kimlik bilgisine göre.
  const credential = params.code ?? params.refresh_token ?? ""
  const { success } = await oauthTokenLimiter.limit(`cred:${hashSecret(`${clientId}|${credential}`)}`)
  if (!success) return oauthError("slow_down", "Çok fazla istek.", 429)

  const fp = firstPartyClient(clientId)
  const expectedResource = resourceFor(clientId)
  if (params.resource && normalizeResource(params.resource) !== expectedResource) {
    return oauthError("invalid_target", "Bilinmeyen kaynak.")
  }

  if (params.grant_type === "authorization_code") {
    const code = await consumeAuthCode(params.code ?? "")
    if (!code || code.clientId !== clientId || code.resource !== expectedResource) {
      return oauthError("invalid_grant", "Kod geçersiz ya da kullanılmış.")
    }
    // OAuth 2.1: gönderildiyse birebir eşleşmeli; asıl bağ PKCE.
    if (params.redirect_uri && !redirectMatches([code.redirectUri], params.redirect_uri)) {
      return oauthError("invalid_grant", "redirect_uri uyuşmuyor.")
    }
    if (!verifyPkce(params.code_verifier, code.codeChallenge)) {
      return oauthError("invalid_grant", "PKCE doğrulanamadı.")
    }

    if (fp) {
      const [user] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, code.userId), isNull(users.archivedAt)))
        .limit(1)
      if (!user) return oauthError("invalid_grant", "Hesap kullanılamıyor.")
      const scopes = (code.scopes ?? fp.scopes).filter((s) => fp.scopes.includes(s))
      // Cihaz bilgisi bu istekten: Custom Tab'ın değil uygulamanın User-Agent'ı.
      const { grantId, sessionId } = await createSessionGrant({
        userId: code.userId,
        clientId: fp.clientId,
        clientName: fp.name,
        scopes,
        resource: fp.resource,
        passkeyId: code.passkeyId ?? null,
        device: await readRequestDeviceInfo(),
      })
      let tokens: Awaited<ReturnType<typeof issueTokens>>
      try {
        tokens = await issueTokens({ grantId, scopes })
      } catch (err) {
        await deleteSessionGrant(sessionId)
        throw err
      }
      void touchClient(clientId)
      return oauthJson(tokens)
    }

    if (!code.grantId) return oauthError("invalid_grant", "İzin geçersiz.")
    const [grant] = await db
      .select({ scopes: oauthGrants.scopes })
      .from(oauthGrants)
      .innerJoin(users, eq(users.id, oauthGrants.userId))
      .where(
        and(
          eq(oauthGrants.id, code.grantId),
          isNull(oauthGrants.revokedAt),
          isNull(users.archivedAt),
        ),
      )
      .limit(1)
    if (!grant) return oauthError("invalid_grant", "İzin geçersiz.")
    void touchClient(clientId)
    return oauthJson(await issueTokens({ grantId: code.grantId, scopes: grant.scopes as Scope[] }))
  }

  if (params.grant_type === "refresh_token") {
    const res = await rotateRefreshToken(params.refresh_token ?? "", clientId)
    if (!res.ok) return oauthError("invalid_grant", "Yenileme token'ı geçersiz.")
    void touchClient(clientId)
    return oauthJson(res.tokens)
  }

  return oauthError("unsupported_grant_type")
}
