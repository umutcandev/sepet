import "server-only"

// Token/kayıt uçları tarayıcıdan da çağrılabilir (MCP Inspector); çerez
// kullanılmadığı için CORS geniş açık, yanıtlar asla önbelleğe alınmaz.
export const OAUTH_CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, MCP-Protocol-Version",
  "Access-Control-Max-Age": "86400",
}

const NO_STORE = { "Cache-Control": "no-store", Pragma: "no-cache" }

export function oauthJson(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(body, { status, headers: { ...OAUTH_CORS, ...NO_STORE, ...headers } })
}

export function oauthError(error: string, description?: string, status = 400) {
  return oauthJson(
    { error, ...(description ? { error_description: description } : {}) },
    status,
  )
}

export function preflight() {
  return new Response(null, { status: 204, headers: OAUTH_CORS })
}

/** Form ya da JSON gövde; ikisi de düz anahtar-değer olarak okunur. */
export async function readParams(req: Request): Promise<Record<string, string>> {
  const type = req.headers.get("content-type") ?? ""
  const text = await req.text()
  if (text.length > 16_384) return {}
  if (type.includes("application/json")) {
    try {
      const obj = JSON.parse(text) as Record<string, unknown>
      return Object.fromEntries(
        Object.entries(obj).filter(([, v]) => typeof v === "string"),
      ) as Record<string, string>
    } catch {
      return {}
    }
  }
  return Object.fromEntries(new URLSearchParams(text))
}

/** HTTP Basic istemci kimliği (client_secret_basic) varsa çözer. */
export function basicCredentials(req: Request): { id: string; secret: string } | null {
  const h = req.headers.get("authorization")
  if (!h?.startsWith("Basic ")) return null
  try {
    const [id, ...rest] = Buffer.from(h.slice(6), "base64").toString("utf8").split(":")
    return { id: decodeURIComponent(id), secret: decodeURIComponent(rest.join(":")) }
  } catch {
    return null
  }
}

export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "anon"
}
