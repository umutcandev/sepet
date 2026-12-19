import "server-only"
import { randomBytes } from "node:crypto"
import { eq } from "drizzle-orm"
import { z } from "zod"

import { db, oauthClients, type OAuthClientKind } from "@/lib/db"
import { redis } from "@/lib/redis"
import { hashSecret, safeEqual } from "@/lib/auth/codes"
import { oauthCimdFetchLimiter } from "@/lib/security/rate-limit"
import { fetchPublicJson } from "./safe-fetch"
import { firstPartyClient } from "./first-party"
import { parseRedirectUri } from "./redirect"

export type ResolvedClient = {
  clientId: string
  kind: OAuthClientKind
  name: string
  logoUri: string | null
  redirectUris: string[]
  /** Tüm redirect adresleri bilinen bir üreticinin alanında. */
  verified: boolean
  /** Rozet için: claude.ai, chatgpt.com… */
  verifiedHost: string | null
  authMethod: "none" | "client_secret_post"
}

// Doğrulanmış rozet: redirect adresinin ait olduğu bilinen üreticiler.
const KNOWN_HOSTS: Record<string, string> = {
  "claude.ai": "Claude",
  "claude.com": "Claude",
  "chatgpt.com": "ChatGPT",
  "vscode.dev": "Visual Studio Code",
  "insiders.vscode.dev": "Visual Studio Code",
}

function verifiedHostOf(redirectUris: string[]): string | null {
  let host: string | null = null
  for (const r of redirectUris) {
    const url = parseRedirectUri(r)
    if (!url || url.protocol !== "https:" || !KNOWN_HOSTS[url.hostname]) return null
    if (host && host !== url.hostname) return null
    host = url.hostname
  }
  return host
}

const CIMD_TTL_S = 24 * 60 * 60
const CIMD_NEGATIVE_TTL_S = 5 * 60

const metadataSchema = z.object({
  client_id: z.string().optional(),
  client_name: z.string().trim().min(1).max(100).optional(),
  logo_uri: z.string().url().max(2048).optional(),
  redirect_uris: z.array(z.string().max(2048)).min(1).max(10),
  token_endpoint_auth_method: z.string().optional(),
  grant_types: z.array(z.string()).optional(),
  response_types: z.array(z.string()).optional(),
  scope: z.string().max(500).optional(),
})

function safeLogo(uri: string | undefined): string | null {
  if (!uri) return null
  try {
    return new URL(uri).protocol === "https:" ? uri : null
  } catch {
    return null
  }
}

function fallbackName(redirectUris: string[], clientId: string): string {
  const host = verifiedHostOf(redirectUris)
  if (host) return KNOWN_HOSTS[host]
  try {
    return new URL(clientId).hostname
  } catch {
    return "Bilinmeyen uygulama"
  }
}

export function isCimdClientId(clientId: string): boolean {
  try {
    const url = new URL(clientId)
    return url.protocol === "https:" && url.pathname !== "/" && !url.hash
  } catch {
    return false
  }
}

async function resolveCimd(clientId: string): Promise<ResolvedClient | null> {
  const cacheKey = `oauth:cimd:${hashSecret(clientId)}`
  const cached = await redis.get<ResolvedClient | "invalid">(cacheKey).catch(() => null)
  if (cached === "invalid") return null
  if (cached) return cached

  const { success } = await oauthCimdFetchLimiter.limit(new URL(clientId).hostname)
  if (!success) return null
  const invalid = async () => {
    await redis.set(cacheKey, "invalid", { ex: CIMD_NEGATIVE_TTL_S }).catch(() => {})
    return null
  }

  let doc: unknown
  try {
    doc = await fetchPublicJson(clientId)
  } catch (err) {
    console.warn("[oauth] CIMD fetch failed", (err as Error).message)
    return invalid()
  }
  const parsed = metadataSchema.safeParse(doc)
  if (!parsed.success || parsed.data.client_id !== clientId) return invalid()
  const redirectUris = parsed.data.redirect_uris.filter((r) => parseRedirectUri(r))
  if (redirectUris.length === 0) return invalid()

  const verifiedHost = verifiedHostOf(redirectUris)
  const client: ResolvedClient = {
    clientId,
    kind: "cimd",
    name: parsed.data.client_name ?? fallbackName(redirectUris, clientId),
    logoUri: safeLogo(parsed.data.logo_uri),
    redirectUris,
    verified: verifiedHost !== null,
    verifiedHost,
    authMethod: "none",
  }
  await redis.set(cacheKey, client, { ex: CIMD_TTL_S }).catch(() => {})
  return client
}

export async function resolveClient(clientId: string): Promise<ResolvedClient | null> {
  if (!clientId || clientId.length > 2048) return null
  const fp = firstPartyClient(clientId)
  if (fp) {
    return {
      clientId: fp.clientId,
      kind: "first_party",
      name: fp.name,
      logoUri: null,
      redirectUris: fp.redirectUris,
      verified: true,
      verifiedHost: null,
      authMethod: "none",
    }
  }
  if (isCimdClientId(clientId)) return resolveCimd(clientId)

  const [row] = await db
    .select()
    .from(oauthClients)
    .where(eq(oauthClients.clientId, clientId))
    .limit(1)
  if (!row) return null
  const verifiedHost = verifiedHostOf(row.redirectUris)
  return {
    clientId: row.clientId,
    kind: row.kind,
    name: row.name,
    logoUri: row.logoUri,
    redirectUris: row.redirectUris,
    verified: verifiedHost !== null,
    verifiedHost,
    authMethod: row.secretHash ? "client_secret_post" : "none",
  }
}

export async function verifyClientSecret(clientId: string, secret: string): Promise<boolean> {
  const [row] = await db
    .select({ secretHash: oauthClients.secretHash })
    .from(oauthClients)
    .where(eq(oauthClients.clientId, clientId))
    .limit(1)
  if (!row?.secretHash) return false
  return safeEqual(row.secretHash, hashSecret(secret))
}

export async function touchClient(clientId: string): Promise<void> {
  if (isCimdClientId(clientId)) return
  await db
    .update(oauthClients)
    .set({ lastUsedAt: new Date() })
    .where(eq(oauthClients.clientId, clientId))
    .catch(() => {})
}

export type RegistrationResult =
  | {
      ok: true
      body: {
        client_id: string
        client_secret?: string
        client_id_issued_at: number
        client_name: string
        redirect_uris: string[]
        token_endpoint_auth_method: string
        grant_types: string[]
        response_types: string[]
      }
    }
  | { ok: false; error: "invalid_redirect_uri" | "invalid_client_metadata"; description: string }

/** RFC 7591 dinamik istemci kaydı. */
export async function registerClient(raw: unknown): Promise<RegistrationResult> {
  const parsed = metadataSchema.safeParse(raw)
  if (!parsed.success) {
    return { ok: false, error: "invalid_client_metadata", description: "Geçersiz istemci bilgisi." }
  }
  const m = parsed.data
  const redirectUris = m.redirect_uris
  if (redirectUris.some((r) => !parseRedirectUri(r))) {
    return { ok: false, error: "invalid_redirect_uri", description: "Geçersiz redirect_uri." }
  }
  const authMethod = m.token_endpoint_auth_method ?? "none"
  if (!["none", "client_secret_post", "client_secret_basic"].includes(authMethod)) {
    return {
      ok: false,
      error: "invalid_client_metadata",
      description: "token_endpoint_auth_method desteklenmiyor.",
    }
  }
  if (m.grant_types?.some((g) => g !== "authorization_code" && g !== "refresh_token")) {
    return { ok: false, error: "invalid_client_metadata", description: "grant_types desteklenmiyor." }
  }

  const clientId = `sp_dcr_${randomBytes(16).toString("base64url")}`
  const secret =
    authMethod === "none" ? undefined : randomBytes(32).toString("base64url")
  const name = m.client_name ?? fallbackName(redirectUris, clientId)

  await db.insert(oauthClients).values({
    clientId,
    kind: "dcr",
    name,
    logoUri: safeLogo(m.logo_uri),
    redirectUris,
    secretHash: secret ? hashSecret(secret) : null,
    metadata: { scope: m.scope ?? null },
  })

  return {
    ok: true,
    body: {
      client_id: clientId,
      ...(secret ? { client_secret: secret } : {}),
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: name,
      redirect_uris: redirectUris,
      token_endpoint_auth_method: authMethod,
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
  }
}
