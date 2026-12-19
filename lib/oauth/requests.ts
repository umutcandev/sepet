import "server-only"
import { randomBytes } from "node:crypto"

import { redis } from "@/lib/redis"
import { hashSecret } from "@/lib/auth/codes"
import { AUTH_CODE_TTL_S, AUTH_REQUEST_TTL_S, type Scope } from "./config"

// Yetkilendirme isteği (rıza ekranına kadar) ve tek kullanımlık kod, Redis'te.

export type AuthRequest = {
  clientId: string
  redirectUri: string
  state: string | null
  codeChallenge: string
  resource: string
  scopes: Scope[]
  createdAt: number
}

export async function saveAuthRequest(req: AuthRequest): Promise<string> {
  const id = randomBytes(18).toString("base64url")
  await redis.set(`oauth:areq:${id}`, req, { ex: AUTH_REQUEST_TTL_S })
  return id
}

export async function getAuthRequest(id: string): Promise<AuthRequest | null> {
  if (!/^[A-Za-z0-9_-]{24}$/.test(id)) return null
  return redis.get<AuthRequest>(`oauth:areq:${id}`)
}

export async function deleteAuthRequest(id: string): Promise<void> {
  await redis.del(`oauth:areq:${id}`)
}

export type AuthCode = {
  userId: string
  /** Birinci tarafta null: izin, cihaz oturumuyla birlikte token değişiminde açılır. */
  grantId: string | null
  clientId: string
  redirectUri: string
  codeChallenge: string
  resource: string
  scopes?: Scope[]
  /** Yetkilendiren web oturumunun geçiş anahtarı: silinince uygulama oturumu da düşer (CASCADE). */
  passkeyId?: string | null
}

export async function issueAuthCode(payload: AuthCode): Promise<string> {
  const code = randomBytes(32).toString("base64url")
  await redis.set(`oauth:code:${hashSecret(code)}`, payload, { ex: AUTH_CODE_TTL_S })
  return code
}

/** GETDEL: kod ikinci kez kullanılamaz. */
export async function consumeAuthCode(code: string): Promise<AuthCode | null> {
  if (!/^[A-Za-z0-9_-]{43}$/.test(code)) return null
  return redis.getdel<AuthCode>(`oauth:code:${hashSecret(code)}`)
}
