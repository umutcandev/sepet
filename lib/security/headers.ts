import { KILER_IMAGE_BASE } from "@/lib/kiler/image"

const isDev = process.env.NODE_ENV !== "production"

const scriptSrc = isDev
  ? "'self' 'unsafe-inline' 'unsafe-eval'"
  : "'self' 'unsafe-inline' 'wasm-unsafe-eval' 'unsafe-eval'"

// Fiş/avatar ve ürün görsellerinin origin'i env'den gelir; adres değişince CSP
// kendiliğinden uyar.
function originOf(url: string | undefined): string | null {
  try {
    return new URL(url ?? "").origin
  } catch {
    return null
  }
}

const imgSrc = [
  "'self' data: blob:",
  "https://lh3.googleusercontent.com",
  // Facebook profil fotoğrafı CDN'leri.
  "https://platform-lookaside.fbsbx.com https://*.fbcdn.net",
  originOf(KILER_IMAGE_BASE),
  // Blog görselleri MDX'te doğrudan bu adresle geçer.
  "https://cdn.trysepet.com",
  originOf(process.env.R2_PUBLIC_BASE_URL),
]

const CSP = [
  "default-src 'self'",
  `script-src ${scriptSrc}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src ${[...new Set(imgSrc.filter(Boolean))].join(" ")}`,
  "font-src 'self' data:",
  // tiles.openfreemap.org: harita vektör döşemeleri, TileJSON ve yazı tipleri
  // (MapLibre hepsini fetch ile çeker; worker'ı ise aynı origin'den gelir).
  "connect-src 'self' https://accounts.google.com https://*.upstash.io https://tiles.openfreemap.org",
  // Blog gömmeleri: X gönderisi (mdx-x-post.tsx) ve YouTube videosu (mdx-youtube.tsx).
  "frame-src https://accounts.google.com https://platform.twitter.com https://www.youtube-nocookie.com",
  "frame-ancestors 'none'",
  // Sosyal giriş form POST'u sağlayıcıya redirect eder; form-action zincir
  // boyunca uygulanır (Firefox/Safari).
  "form-action 'self' https://accounts.google.com https://www.facebook.com https://m.facebook.com https://web.facebook.com",
  "base-uri 'self'",
].join("; ")

export function applySecurityHeaders(h: Headers) {
  h.set("Content-Security-Policy", CSP)
  h.set("X-Frame-Options", "DENY")
  h.set("X-Content-Type-Options", "nosniff")
  h.set("Referrer-Policy", "strict-origin-when-cross-origin")
  // publickey-credentials-*: geçiş anahtarları. Varsayılan izin listesi zaten
  // 'self'; açık yazılması üçüncü taraf iframe'lere asla devredilmeyeceğini belgeler.
  h.set(
    "Permissions-Policy",
    "camera=(self), microphone=(self), geolocation=(self), publickey-credentials-get=(self), publickey-credentials-create=(self)",
  )
}
