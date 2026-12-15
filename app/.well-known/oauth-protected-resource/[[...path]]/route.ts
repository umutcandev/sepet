import { generateProtectedResourceMetadata } from "mcp-handler"

import { ISSUER, MCP_RESOURCE, SCOPES } from "@/lib/oauth/config"
import { oauthJson, preflight } from "@/lib/oauth/http"

// RFC 9728: hem kök hem /mcp son ekli yol aynı belgeyi döner.
export function GET() {
  return oauthJson(
    generateProtectedResourceMetadata({
      authServerUrls: [ISSUER],
      resourceUrl: MCP_RESOURCE,
      additionalMetadata: {
        scopes_supported: [...SCOPES],
        bearer_methods_supported: ["header"],
        resource_name: "Sepet",
      },
    }),
    200,
    { "Cache-Control": "public, max-age=3600" },
  )
}

export const OPTIONS = preflight
