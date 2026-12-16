import { resolveClient, verifyClientSecret } from "@/lib/oauth/clients"
import { basicCredentials, oauthError, oauthJson, preflight, readParams } from "@/lib/oauth/http"
import { revokeToken } from "@/lib/oauth/tokens"

export const runtime = "nodejs"

export const OPTIONS = preflight

// RFC 7009: bilinmeyen token için de 200.
export async function POST(req: Request) {
  const params = await readParams(req)
  const basic = basicCredentials(req)
  const clientId = basic?.id ?? params.client_id ?? ""
  const client = await resolveClient(clientId)
  if (!client) return oauthError("invalid_client", undefined, 401)
  if (client.authMethod === "client_secret_post") {
    const secret = basic?.secret ?? params.client_secret
    if (!secret || !(await verifyClientSecret(clientId, secret))) {
      return oauthError("invalid_client", undefined, 401)
    }
  }
  if (params.token) await revokeToken(params.token, client.clientId)
  return oauthJson({})
}
