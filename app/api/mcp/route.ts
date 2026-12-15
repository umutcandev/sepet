import { createMcpHandler, withMcpAuth } from "mcp-handler"
import type { AuthInfo } from "@modelcontextprotocol/server"

import { MCP_RESOURCE, mcpEnabled } from "@/lib/oauth/config"
import { verifyAccessToken, type AccessContext } from "@/lib/oauth/tokens"
import { mcpGrantLimiter } from "@/lib/security/rate-limit"
import { INSTRUCTIONS, SERVER_INFO, buildServer, toolScope } from "@/lib/mcp/server"

export const runtime = "nodejs"
export const maxDuration = 300

const RESOURCE_METADATA = "/.well-known/oauth-protected-resource"

// Tarayıcı origin'i yalnız izin listesindeyse (DNS rebinding); sunucudan sunucuya istekte Origin yok.
const ALLOWED_ORIGINS = new Set(
  (process.env.MCP_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
)

function originAllowed(req: Request): boolean {
  const origin = req.headers.get("origin")
  if (!origin) return true
  if (ALLOWED_ORIGINS.has(origin)) return true
  return process.env.NODE_ENV !== "production" && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
}

const accessByToken = new WeakMap<Request, AccessContext>()

async function verify(req: Request, token?: string): Promise<AuthInfo | undefined> {
  const access = accessByToken.get(req)
  if (!token || !access) return undefined
  return {
    token,
    clientId: access.clientId,
    scopes: access.scopes,
    expiresAt: access.expiresAt,
    resource: new URL(MCP_RESOURCE),
  }
}

function jsonRpcError(status: number, message: string, headers: Record<string, string> = {}) {
  return Response.json(
    { jsonrpc: "2.0", error: { code: -32000, message }, id: null },
    { status, headers },
  )
}

// tools/call: gövdeyi ayrıştırmadan Mcp-Name başlığından, yoksa gövdeden araç adı.
async function calledTool(req: Request): Promise<string | null> {
  const header = req.headers.get("mcp-name")
  if (header && req.headers.get("mcp-method") === "tools/call") return header
  try {
    const body = (await req.clone().json()) as { method?: string; params?: { name?: string } }
    return body?.method === "tools/call" ? (body.params?.name ?? null) : null
  } catch {
    return null
  }
}

async function handle(req: Request): Promise<Response> {
  const access = accessByToken.get(req)
  if (!access) return jsonRpcError(401, "unauthorized")

  const { success, reset } = await mcpGrantLimiter.limit(`grant:${access.grantId}`)
  if (!success) {
    return jsonRpcError(429, "rate_limited", {
      "Retry-After": String(Math.max(1, Math.ceil((reset - Date.now()) / 1000))),
    })
  }

  // Kapsamı olmayan araç: 403 insufficient_scope; istemci yeniden yetkilendirme başlatır.
  const tool = req.method === "POST" ? await calledTool(req) : null
  const needed = tool ? toolScope(tool) : undefined
  if (needed && !access.scopes.includes(needed)) {
    const origin = new URL(MCP_RESOURCE).origin
    return jsonRpcError(403, "insufficient_scope", {
      "WWW-Authenticate": `Bearer error="insufficient_scope", scope="${[...access.scopes, needed].join(" ")}", resource_metadata="${origin}${RESOURCE_METADATA}"`,
    })
  }

  const handler = createMcpHandler((server) => buildServer(server, access), {
    serverInfo: SERVER_INFO,
    instructions: INSTRUCTIONS,
    capabilities: { tools: {}, prompts: {} },
  })
  return handler(req)
}

const authed = withMcpAuth(handle, verify, {
  required: true,
  resourceMetadataPath: RESOURCE_METADATA,
  resourceUrl: new URL(MCP_RESOURCE).origin,
})

async function entry(req: Request): Promise<Response> {
  if (!mcpEnabled()) return new Response("Not Found", { status: 404 })
  if (!originAllowed(req)) return jsonRpcError(403, "origin_not_allowed")
  // DB/Redis kesintisi 401 olmasın: istemci gereksiz yere yeniden yetkilendirme başlatır.
  const token = req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (token) {
    try {
      const access = await verifyAccessToken(token)
      if (access) accessByToken.set(req, access)
    } catch (err) {
      console.error("[mcp] token verification failed", err)
      return jsonRpcError(503, "temporarily_unavailable", { "Retry-After": "5" })
    }
  }
  return authed(req)
}

export { entry as GET, entry as POST, entry as DELETE }

export function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
      "Access-Control-Allow-Headers":
        "Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id, Mcp-Method, Mcp-Name, Last-Event-ID",
      "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
      "Access-Control-Max-Age": "86400",
    },
  })
}
