/**
 * Sepet → Kiler kimlik doğrulaması: `Authorization: Bearer <keyId>.<secret>`.
 *
 * Bu dosya bağımlılıksızdır (sadece node:crypto) ve Sepet'e birebir kopyalanır
 * (Sepet'te `lib/kiler/token.ts`). Token sadece sunucuda tutulur; tarayıcıya,
 * loglara ve URL'lere asla yazılmaz.
 *
 *   keyId:  ^[a-z0-9][a-z0-9-]{2,63}$   (ör. sepet-prod-2026-12)
 *   secret: en az 32 bayt rastgele değerin base64url hâli (43+ karakter)
 */
import { createHash, timingSafeEqual } from "node:crypto"

export const KEY_ID_RE = /^[a-z0-9][a-z0-9-]{2,63}$/
export const SECRET_RE = /^[A-Za-z0-9_-]{43,256}$/
const BEARER_RE = /^Bearer ([a-z0-9][a-z0-9-]{2,63})\.([A-Za-z0-9_-]{43,256})$/

/** İstemci tarafı: istek header'ı. */
export function authorizationHeader(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}` }
}

export function makeToken(keyId: string, secret: string): string {
  return `${keyId}.${secret}`
}

/** Sunucu tarafı: header'dan (keyId, secret). Biçim bozuksa null. */
export function parseBearer(header: string | undefined | null): { keyId: string; secret: string } | null {
  const m = BEARER_RE.exec(header ?? "")
  return m ? { keyId: m[1]!, secret: m[2]! } : null
}

/**
 * Sabit zamanlı karşılaştırma. İki taraf önce SHA-256'dan geçirilir; böylece
 * uzunluk farkı da zamanlamadan sızmaz.
 */
export function safeEqual(a: string | Uint8Array, b: string | Uint8Array): boolean {
  const ha = createHash("sha256").update(a).digest()
  const hb = createHash("sha256").update(b).digest()
  return timingSafeEqual(ha, hb)
}
