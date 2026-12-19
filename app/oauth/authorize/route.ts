import { NextResponse } from "next/server"
import { and, eq, isNull } from "drizzle-orm"

import { auth, signIn } from "@/auth"
import { db, userSessions } from "@/lib/db"
import { clearSessionCookies, hasSessionCookie } from "@/lib/auth/session-cookie"
import { hasSudo } from "@/lib/auth/sudo"
import { webCtx } from "@/lib/services/context"
import { revokeSession } from "@/lib/services/sessions"
import {
  ISSUER,
  mcpEnabled,
  normalizeResource,
  parseScopes,
} from "@/lib/oauth/config"
import { resolveClient } from "@/lib/oauth/clients"
import { expectedResource, firstPartyClient, parseLoginMethod } from "@/lib/oauth/first-party"
import { clientIp } from "@/lib/oauth/http"
import { isValidChallenge } from "@/lib/oauth/pkce"
import { buildRedirect, redirectMatches } from "@/lib/oauth/redirect"
import { issueAuthCode, saveAuthRequest } from "@/lib/oauth/requests"
import { oauthAuthorizeLimiter } from "@/lib/security/rate-limit"

export const runtime = "nodejs"

// jwt callback sid'i 60 sn'de bir kontrol eder; uzun ömürlü token vermeden önce doğrudan bakılır.
async function sessionOpen(userId: string, sid: string): Promise<boolean> {
  const [row] = await db
    .select({ id: userSessions.id })
    .from(userSessions)
    .where(
      and(eq(userSessions.id, sid), eq(userSessions.userId, userId), isNull(userSessions.revokedAt)),
    )
    .limit(1)
  return Boolean(row)
}

// İstemci ve redirect doğrulanmadan hata asla redirect_uri'ye gönderilmez;
// ana sayfadaki bağlantı dialog'unda gösterilir.
function consentError(code: string) {
  return NextResponse.redirect(`${ISSUER}/?baglanti_hata=${code}`, 303)
}

export async function GET(req: Request) {
  const { success } = await oauthAuthorizeLimiter.limit(`ip:${clientIp(req)}`)
  if (!success) return consentError("cok_fazla_istek")

  const url = new URL(req.url)
  const p = url.searchParams
  const clientId = p.get("client_id") ?? ""
  const redirectUri = p.get("redirect_uri") ?? ""

  const fp = firstPartyClient(clientId)
  if (!fp && !mcpEnabled()) return consentError("kapali")

  const client = await resolveClient(clientId)
  if (!client) return consentError("istemci_bulunamadi")
  // Tek kayıtlı adres varsa redirect_uri atlanabilir (RFC 6749 §3.1.2.3).
  const effectiveRedirect =
    redirectUri || (client.redirectUris.length === 1 ? client.redirectUris[0] : "")
  if (!effectiveRedirect || !redirectMatches(client.redirectUris, effectiveRedirect)) {
    return consentError("gecersiz_yonlendirme")
  }

  const state = p.get("state")
  const fail = (error: string, description: string) =>
    NextResponse.redirect(
      buildRedirect(effectiveRedirect, {
        error,
        error_description: description,
        state: state ?? undefined,
        iss: ISSUER,
      }),
      303,
    )

  if (p.get("response_type") !== "code") {
    return fail("unsupported_response_type", "Yalnız response_type=code desteklenir.")
  }
  const challenge = p.get("code_challenge")
  if (p.get("code_challenge_method") !== "S256" || !isValidChallenge(challenge)) {
    return fail("invalid_request", "PKCE (S256) zorunludur.")
  }
  const expected = expectedResource(clientId)
  const resource = normalizeResource(p.get("resource") ?? expected)
  if (resource !== expected) {
    return fail("invalid_target", "Bilinmeyen kaynak.")
  }

  if (!fp) {
    const id = await saveAuthRequest({
      clientId: client.clientId,
      redirectUri: effectiveRedirect,
      state,
      codeChallenge: challenge,
      resource,
      scopes: parseScopes(p.get("scope")),
      createdAt: Date.now(),
    })
    return NextResponse.redirect(`${ISSUER}/?baglanti=${id}`, 303)
  }

  // Birinci taraf: rıza ekranı yok, ama 60 günlük token yalnız taze girişe (sudo penceresi)
  // verilir. Çalınmış çerez yetmez; kullanıcı hesabını giriş ekranında seçer.
  const session = await auth()
  const userId = session?.user?.id
  const sid = session?.sid
  const open = Boolean(userId && sid && (await sessionOpen(userId, sid)))
  const fresh =
    open && p.get("prompt") !== "login" && (await hasSudo(userId as string, sid as string))
  if (!fresh) {
    if (open) await revokeSession(webCtx(userId as string), sid as string)
    // Bayat çerez kalırsa Google dönüşü hesap bağlama sanılır ve akış kaybolur.
    if (await hasSessionCookie()) await clearSessionCookies()
    const backUrl = new URL(url)
    backUrl.searchParams.delete("prompt")
    const back = `${backUrl.pathname}${backUrl.search}`
    const method = parseLoginMethod(p.get("login_method"))
    if (method === "google") await signIn("google", { redirectTo: back })
    const login = new URL("/oauth/giris", ISSUER)
    login.searchParams.set("donus", back)
    if (method) login.searchParams.set("yontem", method)
    return NextResponse.redirect(login, 303)
  }

  const requested = parseScopes(p.get("scope"))
  const scopes = fp.scopes.filter((s) => requested.includes(s))
  const code = await issueAuthCode({
    userId: userId as string,
    grantId: null,
    clientId: fp.clientId,
    redirectUri: effectiveRedirect,
    codeChallenge: challenge,
    resource,
    scopes: scopes.length > 0 ? scopes : fp.scopes,
  })
  return NextResponse.redirect(
    buildRedirect(effectiveRedirect, { code, state: state ?? undefined, iss: ISSUER }),
    303,
  )
}
