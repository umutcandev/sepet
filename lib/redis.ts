import { Redis } from "@upstash/redis"

if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
  throw new Error(
    "UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN is not set",
  )
}

export const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
})

// Fiyat, şube ve ürün verisini Kiler cache'ler; Sepet yalnız kendi AI
// eşleşme sonuçlarını tutar. Kiler'in ürün detayı cache'iyle aynı süre.
export const MATCH_TTL = 60 * 60 * 3 // 3 saat
