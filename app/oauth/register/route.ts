import { mcpEnabled } from "@/lib/oauth/config"
import { registerClient } from "@/lib/oauth/clients"
import { clientIp, oauthError, oauthJson, preflight } from "@/lib/oauth/http"
import { oauthRegisterLimiter } from "@/lib/security/rate-limit"

export const runtime = "nodejs"

export const OPTIONS = preflight

// RFC 7591 dinamik kayıt. CIMD tercih edilir; bu uç eski istemciler için açık.
export async function POST(req: Request) {
  if (!mcpEnabled()) return oauthError("temporarily_unavailable", undefined, 503)
  const { success } = await oauthRegisterLimiter.limit(`ip:${clientIp(req)}`)
  if (!success) return oauthError("slow_down", "Çok fazla kayıt isteği.", 429)

  let body: unknown
  try {
    const text = await req.text()
    if (text.length > 8192) return oauthError("invalid_client_metadata", "Gövde çok büyük.")
    body = JSON.parse(text)
  } catch {
    return oauthError("invalid_client_metadata", "Gövde JSON olmalı.")
  }

  const res = await registerClient(body)
  if (!res.ok) return oauthError(res.error, res.description)
  return oauthJson(res.body, 201)
}
