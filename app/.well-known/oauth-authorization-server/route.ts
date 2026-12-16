import { ISSUER, SCOPES } from "@/lib/oauth/config"
import { oauthJson, preflight } from "@/lib/oauth/http"

// RFC 8414 yetkilendirme sunucusu metadata'sı.
export function GET() {
  return oauthJson(
    {
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/oauth/authorize`,
      token_endpoint: `${ISSUER}/oauth/token`,
      registration_endpoint: `${ISSUER}/oauth/register`,
      revocation_endpoint: `${ISSUER}/oauth/revoke`,
      scopes_supported: SCOPES,
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
      revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
      code_challenge_methods_supported: ["S256"],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
      ui_locales_supported: ["tr", "en"],
    },
    200,
    { "Cache-Control": "public, max-age=3600" },
  )
}

export const OPTIONS = preflight
