import "server-only"

import { redis } from "@/lib/redis"
import { nominatimLimiter } from "@/lib/security/rate-limit"

// Nominatim sunucudan çağrılır: kullanıcının IP'si OSM'ye gitmez, koordinat
// ~100 m'ye yuvarlanır. Kullanım politikası: tanıtıcı User-Agent, global 1 istek/sn, önbellek.
const CACHE_TTL = 60 * 60 * 24 * 30
const USER_AGENT = "Sepet/1.0 (+https://trysepet.com)"

export type ReverseGeocodeResult = {
  /** "Mahalle/İlçe, İl" */
  label: string | null
  province: string | null
  district: string | null
  countryCode: string | null
}

type NominatimReverse = {
  display_name?: string
  address?: Record<string, string>
}

function parse(data: NominatimReverse): ReverseGeocodeResult {
  const a = data.address ?? {}
  const locality =
    a.suburb || a.neighbourhood || a.quarter || a.town || a.village || a.city_district
  const province = a.province || a.city || a.state || null
  const city = a.city || a.province || a.state || a.county
  const parts = [locality, city].filter(Boolean)
  return {
    label: parts.length > 0 ? parts.join(", ") : (data.display_name ?? null),
    province,
    district: a.town || a.city_district || a.county || null,
    countryCode: a.country_code?.toLowerCase() ?? null,
  }
}

async function acquireSlot(): Promise<boolean> {
  for (let i = 0; i < 2; i++) {
    const { success, reset } = await nominatimLimiter.limit("global")
    if (success) return true
    await new Promise((r) =>
      setTimeout(r, Math.min(1100, Math.max(50, reset - Date.now()))),
    )
  }
  return false
}

/** Hata, limit ya da zaman aşımında null (sessiz). */
export async function reverseGeocode(
  lat: number,
  lng: number,
): Promise<ReverseGeocodeResult | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null

  const qLat = lat.toFixed(3)
  const qLng = lng.toFixed(3)
  const cacheKey = `geo:reverse:v2:${qLat}:${qLng}`
  try {
    const cached = await redis.get<ReverseGeocodeResult>(cacheKey)
    if (cached) return cached
  } catch (err) {
    console.error("[reverse-geocode] cache read failed", err)
  }

  try {
    if (!(await acquireSlot())) return null
    const res = await fetch(
      "https://nominatim.openstreetmap.org/reverse?format=jsonv2" +
        `&lat=${qLat}&lon=${qLng}&zoom=14&accept-language=tr`,
      {
        headers: { Accept: "application/json", "User-Agent": USER_AGENT },
        signal: AbortSignal.timeout(5000),
      },
    )
    if (!res.ok) return null
    const result = parse((await res.json()) as NominatimReverse)
    if (result.label) {
      await redis.set(cacheKey, result, { ex: CACHE_TTL }).catch(() => {})
    }
    return result
  } catch {
    return null
  }
}
