// İlk eşleşen kazanır: özel önekler genelden önce.
export type ApiLimiterName =
  | "assistant"
  | "products"
  | "location"
  | "receiptUpload"
  | "avatarUpload"
  | "apiV1"

const TABLE: Array<[prefix: string, name: ApiLimiterName]> = [
  ["/api/assistant", "assistant"],
  ["/api/products", "products"],
  ["/api/location", "location"],
  ["/api/v1/location", "location"],
  ["/api/receipts", "receiptUpload"],
  ["/api/v1/uploads/receipt", "receiptUpload"],
  ["/api/avatar", "avatarUpload"],
  ["/api/v1/uploads/avatar", "avatarUpload"],
  ["/api/v1", "apiV1"],
]

// Kalem ürünü değiştirmek ürünleri yeniden fiyatlar: ürün aramasıyla aynı bütçe.
const SELECTION_PATH = /^\/api\/v1\/conversations\/[^/]+\/selection$/

export function apiLimiterFor(path: string): ApiLimiterName | null {
  if (SELECTION_PATH.test(path)) return "products"
  const hit = TABLE.find(([prefix]) => path === prefix || path.startsWith(`${prefix}/`))
  return hit ? hit[1] : null
}

export type BearerLimitDeps = {
  wellFormed: (token: string) => boolean
  /** Yalnız önbellek; DB'ye gitmez. */
  cached: (token: string) => Promise<string | null>
  /** DB aramasından önce IP başına sınır: uydurma token'lar sorgu yağdırmasın. */
  allowLookup: () => Promise<boolean>
  lookup: (token: string) => Promise<string | null>
}

/** Bearer isteğinin hız sınırı kimliği; doğrulanmazsa null ve istek çerez/IP yoluna düşer. */
export async function bearerLimitUser(
  token: string | null,
  deps: BearerLimitDeps,
): Promise<string | null> {
  if (!token || !deps.wellFormed(token)) return null
  try {
    const cached = await deps.cached(token)
    if (cached) return cached
    if (!(await deps.allowLookup())) return null
    return await deps.lookup(token)
  } catch {
    return null
  }
}

export function rateLimitKey(userId: string | null | undefined, ip: string): string {
  return userId ? `user:${userId}` : `ip:${ip}`
}
