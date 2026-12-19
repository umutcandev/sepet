import { SITE_URL } from "@/lib/site"

// Yetkilendirme sunucusu (issuer) web sitesidir; MCP kaynağı ayrı alt alan adında.
export const ISSUER = SITE_URL.replace(/\/+$/, "")

function defaultResource(): string {
  const host = new URL(ISSUER).hostname
  if (host === "www.trysepet.com" || host === "trysepet.com") {
    return "https://mcp.trysepet.com/mcp"
  }
  return `${ISSUER}/mcp`
}

/** RFC 8707 kaynak kimliği; protected resource metadata ile birebir aynı olmalı. */
// Boş env değeri de tanımsız sayılır (".env'de MCP_RESOURCE_URL=").
export const MCP_RESOURCE = (process.env.MCP_RESOURCE_URL?.trim() || defaultResource()).replace(
  /\/+$/,
  "",
)
export const MCP_HOST = new URL(MCP_RESOURCE).host

/** Mobil uygulama API'sinin kaynak kimliği; MCP token'ı burada, bu token MCP'de geçmez. */
export const APP_API_RESOURCE = (process.env.APP_API_RESOURCE?.trim() || `${ISSUER}/api`).replace(
  /\/+$/,
  "",
)

export function normalizeResource(raw: string): string {
  return raw.replace(/\/+$/, "")
}

export const SCOPES = [
  "prices",
  "account.read",
  "data.read",
  "data.write",
  "account.write",
  "offline_access",
] as const
export type Scope = (typeof SCOPES)[number]

/** Rıza ekranında kullanıcının kapatabildiği kapsamlar. */
export const OPTIONAL_SCOPES: ReadonlySet<Scope> = new Set(["data.write", "account.write"])

export function parseScopes(raw: string | null | undefined): Scope[] {
  const requested = (raw ?? "").split(/\s+/).filter(Boolean)
  const known = SCOPES.filter((s) => requested.includes(s))
  return known.length > 0 ? known : [...SCOPES]
}

export const ACCESS_TOKEN_TTL_S = 60 * 60
export const REFRESH_TOKEN_TTL_S = 60 * 24 * 60 * 60
export const AUTH_CODE_TTL_S = 10 * 60
export const AUTH_REQUEST_TTL_S = 15 * 60
export const MAX_ACTIVE_GRANTS = 10
export const DCR_UNUSED_TTL_DAYS = 30

// Özellik bayrağı: kapalıyken /mcp 404, rıza ekranı "yakında" gösterir.
export function mcpEnabled(): boolean {
  return process.env.MCP_ENABLED === "1" || process.env.MCP_ENABLED === "true"
}

/** Kapalı beta: liste boşsa herkes, doluysa yalnız listedeki e-posta/kimlikler. */
export function mcpAllowedFor(user: { id: string; email: string | null }): boolean {
  if (!mcpEnabled()) return false
  const list = (process.env.MCP_BETA_ALLOWLIST ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  if (list.length === 0) return true
  return list.includes(user.id.toLowerCase()) || list.includes((user.email ?? "").toLowerCase())
}
