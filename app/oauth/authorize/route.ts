import { NextResponse } from "next/server"

import { ISSUER, MCP_RESOURCE, mcpEnabled, parseScopes } from "@/lib/oauth/config"
import { resolveClient } from "@/lib/oauth/clients"
import { clientIp } from "@/lib/oauth/http"
import { isValidChallenge } from "@/lib/oauth/pkce"
import { buildRedirect, redirectMatches } from "@/lib/oauth/redirect"
import { saveAuthRequest } from "@/lib/oauth/requests"
import { oauthAuthorizeLimiter } from "@/lib/security/rate-limit"

export const runtime = "nodejs"

// İstemci ve redirect doğrulanmadan hata asla redirect_uri'ye gönderilmez;
// ana sayfadaki bağlantı dialog'unda gösterilir.
function consentError(code: string) {
  return NextResponse.redirect(`${ISSUER}/?baglanti_hata=${code}`, 303)
}

export async function GET(req: Request) {
  if (!mcpEnabled()) return consentError("kapali")
  const { success } = await oauthAuthorizeLimiter.limit(`ip:${clientIp(req)}`)
  if (!success) return consentError("cok_fazla_istek")

  const p = new URL(req.url).searchParams
  const clientId = p.get("client_id") ?? ""
  const redirectUri = p.get("redirect_uri") ?? ""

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
  const resource = (p.get("resource") ?? MCP_RESOURCE).replace(/\/+$/, "")
  if (resource !== MCP_RESOURCE) {
    return fail("invalid_target", "Bilinmeyen kaynak.")
  }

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
