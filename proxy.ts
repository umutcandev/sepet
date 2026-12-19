import NextAuth from "next-auth"
import { NextResponse } from "next/server"
import type { NextRequest, NextFetchEvent } from "next/server"

import type { Ratelimit } from "@upstash/ratelimit"

import { authConfig } from "./auth.config"
import {
  apiV1Limiter,
  assistantBurstLimiter,
  authLimiter,
  avatarUploadLimiter,
  bearerLookupLimiter,
  locationLimiter,
  productLimiter,
  receiptUploadLimiter,
  shareImageLimiter,
  shareViewLimiter,
  transcribeBurstLimiter,
  transcribeDailyLimiter,
} from "@/lib/security/rate-limit"
import { applySecurityHeaders } from "@/lib/security/headers"
import { APP_API_RESOURCE, ISSUER, MCP_HOST } from "@/lib/oauth/config"
import { accessUserId, cachedAccessUserId, looksLikeAccessToken } from "@/lib/oauth/access"
import { apiLimiterFor, rateLimitKey, type ApiLimiterName } from "@/lib/security/api-limits"

function bearerToken(req: { headers: Headers }): string | null {
  return req.headers.get("authorization")?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null
}

const { auth: withAuth } = NextAuth(authConfig)

// Limit seçimi yönlendiricinin gördüğü yolla yapılmalı. `nextUrl.pathname`
// yüzde-kodlamayı korur (`/api/%74ranscribe`); yönlendirici çözülmüş yolu
// eşleştirirse literal karşılaştırmalar kaçar ve istek limitsiz geçerdi.
// Bozuk kodlamada ham yol kalır (o istek zaten hiçbir rotaya düşmez).
function routePath(pathname: string): string {
  try {
    return decodeURIComponent(pathname)
  } catch {
    return pathname
  }
}

function tooManyResponse(reset: number) {
  const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000))
  return new NextResponse(
    JSON.stringify({ error: "rate_limited" }),
    {
      status: 429,
      headers: {
        "content-type": "application/json",
        "retry-after": String(retryAfter),
      },
    },
  )
}

function clientIpOf(req: { headers: Headers }): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "anon"
}

const LIMITERS: Record<ApiLimiterName, Ratelimit> = {
  assistant: assistantBurstLimiter,
  products: productLimiter,
  location: locationLimiter,
  receiptUpload: receiptUploadLimiter,
  avatarUpload: avatarUploadLimiter,
  apiV1: apiV1Limiter,
}

async function limitApi(
  path: string,
  ip: string,
  userId: string | null | undefined,
): Promise<NextResponse | null> {
  if (path.startsWith("/api/auth")) {
    const { success, reset } = await authLimiter.limit(`auth:${ip}`)
    if (!success) return tooManyResponse(reset)
  }

  const key = rateLimitKey(userId, ip)
  const name = apiLimiterFor(path)
  if (name) {
    const { success, reset } = await LIMITERS[name].limit(key)
    if (!success) return tooManyResponse(reset)
  }

  // Sesli giriş: aylık kotaya dahil değil; hesap başına burst + günlük tavan.
  // Kimliksiz istek burada kesilir ki aynı IP'yi paylaşanların bütçesini yiyemesin.
  if (path === "/api/transcribe") {
    if (!userId) {
      return new NextResponse(JSON.stringify({ error: "unauthorized" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      })
    }
    const burst = await transcribeBurstLimiter.limit(key)
    if (!burst.success) return tooManyResponse(burst.reset)
    const daily = await transcribeDailyLimiter.limit(key)
    if (!daily.success) return tooManyResponse(daily.reset)
  }
  return null
}

// Yalnızca /api rotaları için: hız limiti için `req.auth` (userId) gerektiğinden
// NextAuth `withAuth` sarmalayıcısı burada uygulanır. Bu sarmalayıcı her yanıta
// CSRF cookie ekler; bu yüzden SAYFA rotalarına UYGULANMAZ — aksi halde ana
// sayfa/blog gibi statik rotalar Set-Cookie yüzünden CDN'de cache'lenemez.
const apiMiddleware = withAuth(async (req) => {
  const limited = await limitApi(
    routePath(req.nextUrl.pathname),
    clientIpOf(req),
    req.auth?.user?.id,
  )
  if (limited) return limited
  const res = NextResponse.next()
  applySecurityHeaders(res.headers)
  return res
})

// Önbellekte yoksa DB'ye gitmeden önce IP başına sınır: uydurma token'lar sorgu yağdırmasın.
async function bearerUserId(token: string, ip: string): Promise<string | null> {
  if (!looksLikeAccessToken(token)) return null
  try {
    const cached = await cachedAccessUserId(token, APP_API_RESOURCE)
    if (cached) return cached
    const { success } = await bearerLookupLimiter.limit(`ip:${ip}`)
    if (!success) return null
    return await accessUserId(token, APP_API_RESOURCE)
  } catch {
    return null
  }
}

// Uygulama istekleri: çerez yok, withAuth'a (CSRF cookie) girmez. Token yalnız
// anahtar için okunur (önbellekte); asıl doğrulama route'ta (requireActor).
async function bearerApiResponse(req: NextRequest, path: string, userId: string) {
  const limited = await limitApi(path, clientIpOf(req), userId)
  if (limited) return limited
  const res = NextResponse.next()
  applySecurityHeaders(res.headers)
  return res
}

// Sayfa rotaları auth okumaz → CSRF cookie set edilmez → statik/ISR yanıtları
// CDN'de cache'lenebilir. Yalnızca güvenlik başlıkları eklenir (CSP tek kaynak
// burada kalır). /api rotaları auth gerektiren hız-limiti sarmalayıcısına gider.
export default async function proxy(req: NextRequest, ev: NextFetchEvent) {
  const path = routePath(req.nextUrl.pathname)
  const host = req.headers.get("host")?.toLowerCase() ?? ""
  if (host === MCP_HOST && MCP_HOST !== new URL(ISSUER).host) {
    return mcpHostResponse(req, path)
  }
  // MCP Bearer kullanır: çerezli withAuth sarmalayıcısına (CSRF cookie) girmez.
  if (path === "/api/mcp") return NextResponse.next()
  // Yerelde kaynak `${ISSUER}/mcp`.
  if (path === "/mcp" || path === "/mcp/") {
    return NextResponse.rewrite(new URL("/api/mcp", req.url))
  }
  // Herkese açık, CDN'de önbelleklenen JSON: CSP de çerez de eklenmez.
  if (path === "/api/v1/config" || path === "/.well-known/assetlinks.json") {
    return NextResponse.next()
  }
  if (path.startsWith("/api")) {
    // Doğrulanmayan Bearer çerezli sarmalayıcıya düşer: çöp başlıkla kullanıcı limiti IP'ye kaçmasın.
    const token = bearerToken(req)
    const bearerUser = token ? await bearerUserId(token, clientIpOf(req)) : null
    if (bearerUser) return bearerApiResponse(req, path, bearerUser)
    // NextAuth `withAuth` sarmalayıcısı ikinci argümanı route-handler context'i
    // olarak tipler; middleware olarak çağrıldığında runtime NextFetchEvent
    // geçer (NextAuth bunu işler), o yüzden beklenen tipe daraltıyoruz.
    return apiMiddleware(
      req,
      ev as unknown as Parameters<typeof apiMiddleware>[1],
    )
  }
  if (path.startsWith(SHARE_PATH)) {
    return shareResponse(req, path)
  }
  const res = NextResponse.next()
  applySecurityHeaders(res.headers)
  // Şifre sıfırlama / e-posta doğrulama sayfaları tek kullanımlık token'ı
  // URL'de taşır. Varsayılan politika aynı origin'e (RSC, /api/me,
  // /_next/image istekleri) tam URL'yi Referer olarak gönderir; token o
  // isteklerle loglara düşmesin.
  if (TOKEN_PAGE_PATHS.has(path)) {
    res.headers.set("Referrer-Policy", "no-referrer")
  }
  return res
}

const TOKEN_PAGE_PATHS = new Set(["/sifre-sifirla", "/dogrula", "/oauth/android"])

// mcp.trysepet.com yalnız MCP uçlarını sunar; web uygulaması bu host'ta yok
// (çerez ve kopya içerik olmasın). Kök ana sayfaya yönlenir.
function mcpHostResponse(req: NextRequest, path: string) {
  if (path === "/mcp" || path === "/mcp/") {
    return NextResponse.rewrite(new URL("/api/mcp", req.url))
  }
  if (
    path.startsWith("/.well-known/oauth-protected-resource") ||
    path === "/.well-known/oauth-authorization-server"
  ) {
    return NextResponse.next()
  }
  if (path === "/") return NextResponse.redirect(ISSUER, 308)
  return new NextResponse("Not Found", { status: 404 })
}

const SHARE_PATH = "/paylasim/"
// Sohbet görseli /paylasim/[token]/gorsel/[n], fiş görseli /paylasim/fis/[token]/gorsel.
const SHARE_IMAGE_PATH = /^\/paylasim\/(?:fis\/)?[A-Za-z0-9_-]{22}\/gorsel(?:\/|$)/

/* Paylaşılan sayfalar (sohbet, sepet, fiş). URL'nin kendisi erişim anahtarı
   (token), bu yüzden:
   - Referrer-Policy no-referrer: sayfadan dışarı giden bir bağlantı ya da
     istek, Referer başlığında token'ı taşımasın (varsayılan politika aynı
     origin'e tam URL gönderir).
   - X-Robots-Tag: bağlantı bir yerde yayımlansa bile arama motoru dizine
     almasın. robots.txt'te engellemek yerine bu: engellenen sayfanın noindex
     başlığını tarayıcı hiç göremezdi.
   - IP başına hız limiti: token tahmin edilemez, limit yalnızca DB'yi toplu
     taramaya karşı korur. Tavan cömert: operatör NAT'ı arkasında aynı IP'yi
     paylaşan çok sayıda telefon, bir grupta dolaşan bağlantıyı açabilmeli.
   Önbellek başlığı burada yazılmıyor: sayfa `force-dynamic`, Next zaten
   no-store gönderiyor; paylaşım kapatılınca bağlantı anında 404 olur. */
async function shareResponse(req: NextRequest, path: string) {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "anon"
  // Görseller ayrı sayılır: sayfa başına 20'ye kadar istek sayfa limitini yemesin.
  const limiter = SHARE_IMAGE_PATH.test(path)
    ? shareImageLimiter
    : shareViewLimiter
  const { success, reset } = await limiter.limit(`ip:${ip}`)
  const res = success ? NextResponse.next() : shareTooManyResponse(reset)
  applySecurityHeaders(res.headers)
  res.headers.set("Referrer-Policy", "no-referrer")
  res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive")
  return res
}

// Bağlantıyı açan bir insan: JSON yerine okunur bir sayfa.
function shareTooManyResponse(reset: number) {
  const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000))
  return new NextResponse(
    '<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Biraz bekle</title><p style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem;line-height:1.5">Bu bağlantı şu an çok sık açılıyor. Birkaç saniye sonra sayfayı yenileyebilirsin.</p></html>',
    {
      status: 429,
      headers: {
        "content-type": "text/html; charset=utf-8",
        "retry-after": String(retryAfter),
      },
    },
  )
}

// Görsel uzantısı istisnası YALNIZ public/ altındaki statik klasörler için
// (/blog altında dinamik rotalar da var: yalnız blog/authors statik; kapak.svg
// kendi sıkı CSP'sini yazan bir rota).
// Eskiden her yolu kapsıyordu: `/api/products/x.png` gibi dinamik bir rota
// proxy'ye hiç uğramadan çalışıyor, hız limitini ve güvenlik başlıklarını
// atlıyordu. public/'e yeni bir klasör eklenirse buraya da eklenmeli
// (eklenmezse yalnızca proxy'den geçer; güvenli taraf).
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|(?:brand|github|market-logos|client-logos|onboarding|static|blog/authors)/.*\\.(?:svg|png|jpg|jpeg|webp|ico|gif)$|blog/[^/]+/kapak\\.svg$).*)",
  ],
}
