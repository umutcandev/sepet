import { Ratelimit } from "@upstash/ratelimit"

import { redis } from "@/lib/redis"
import { MCP_CATALOG_DAILY_LIMIT } from "@/lib/usage/limits"

export const productLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(60, "1 m"),
  prefix: "rl:products",
  analytics: true,
})

// /api/v1'de özel sınırlayıcısı olmayan uçlar; yalnız döngüyü keser.
export const apiV1Limiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(120, "1 m"),
  prefix: "rl:api:v1",
  analytics: true,
})

// Proxy'de önbellekte olmayan Bearer token'ın DB'de aranması: uydurma token'larla
// limitten önce sorgu yağdırılmasın. CGNAT arkasında da yetecek kadar geniş.
export const bearerLookupLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(600, "1 m"),
  prefix: "rl:bearer:lookup",
  analytics: true,
})

export const authLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "1 m"),
  prefix: "rl:auth",
})

// Konum modalı pin sürükledikçe / mesafe değiştikçe /api/location/nearest'a
// (Kiler'e proxy) istek atar. Debounce + abort var; bu
// limit yalnızca kötüye kullanımı sınırlar, normal etkileşim altında kalır.
export const locationLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(40, "1 m"),
  prefix: "rl:location",
  analytics: true,
})

// Nominatim kamu sunucusu uygulama başına saniyede en fazla 1 istek ister;
// tüm kullanıcılar tek anahtarı paylaşır.
export const nominatimLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.fixedWindow(1, "1 s"),
  prefix: "rl:nominatim",
})

// openrouteservice ücretsiz planı: dakikada 40, günde 2.000 rota. Tüm
// kullanıcılar tek anahtarı paylaşır; tavanlar güvenli tarafta tutulur, çünkü
// tekrarlı aşım hesabı kapattırabilir.
export const orsMinuteLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(30, "1 m"),
  prefix: "rl:ors:minute",
})

export const orsDailyLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.fixedWindow(1800, "1 d"),
  prefix: "rl:ors:daily",
})

// Kullanıcı başı günlük pay: tek hesap ortak kotayı herkes için bitiremesin.
// Yalnız cache'te olmayan (ORS'ye giden) istekler sayılır.
export const orsUserLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.fixedWindow(60, "1 d"),
  prefix: "rl:ors:user",
})

export const receiptUploadLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(20, "1 m"),
  prefix: "rl:receipts:upload",
  analytics: true,
})

// Avatar yükleme (/api/avatar/upload → R2). Profil fotoğrafı nadiren değişir;
// bu yüzden fişten daha sıkı bir tavan yeterli. Yalnızca kötüye kullanımı (R2'ye
// sürekli yükleme) sınırlar, normal kullanıcıyı etkilemez.
export const avatarUploadLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "1 m"),
  prefix: "rl:avatar:upload",
  analytics: true,
})

// /api/assistant/chat — hacim sınırı aylık kotadır (bkz. lib/usage), bu limiter
// onun yerini almaz; ALTYAPI korumasıdır ve iki ayrı deliği kapatır:
//
//  1. Kota dolduğunda uç 402 döner ama her istek yine reserveQuota'nın iki DB
//     sorgusunu çalıştırır — sınırsız hammer'lama DB'yi meşgul eder.
//  2. Kotası olan bir hesapta "istek at → iptal et" döngüsü. İptal artık iade
//     almıyor (bkz. route.ts refundReservation), ama döngüyü tamamen kırmak
//     için hız tavanı da gerekir.
//
// Dakikada 10: sürekli 6 saniyede bir mesaj demek — gerçek kullanıcı bu tavana
// çarpmaz, otomatik döngü ilk saniyede çarpar.
export const assistantBurstLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "1 m"),
  prefix: "rl:assistant:burst",
  analytics: true,
})

// /api/transcribe (sesli giriş → Gemini Flash Lite audio) bilinçli olarak aylık
// kotaya DAHİL DEĞİL ("mesaj mesajdır": üretilen metin /chat'te zaten sayılır).
// Ama gerçek bir AI maliyeti üretir ve eski assistant burst/daily limiter'ı
// kaldırılınca korumasız kaldı. Bu yüzden adanmış bir altyapı limiti uygulanır:
// burst kötü-amaçlı döngüyü kırar, günlük tavan tek bir hesabın bakiyeyi
// tüketmesini sert biçimde imkânsız kılar. Sayılar cömert ama sınırlı: gerçek
// bir sesli kullanıcı (her dikte ayrı kayıt) bu tavanlara çarpmaz.
export const transcribeBurstLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(15, "1 m"),
  prefix: "rl:transcribe:burst",
  analytics: true,
})

export const transcribeDailyLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(80, "1 d"),
  prefix: "rl:transcribe:daily",
  analytics: true,
})

// Veri dışa aktarma (/api/privacy/export). Her istek tüm kullanıcı verisini
// derleyip fiş görsellerini R2'den çekip ZIP'ler — pahalı. Hesap özelinde
// (userId anahtarıyla) sıkı bir tavan: normal kullanıcı nadiren dışa aktarır,
// bu limit yalnızca tekrar tekrar tetikleyen kötüye kullanımı sınırlar.
export const exportLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(5, "10 m"),
  prefix: "rl:privacy:export",
  analytics: true,
})

// Yanıt bildirme, hesap başına.
export const reportLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "1 h"),
  prefix: "rl:report",
  analytics: true,
})

// Bildirim e-postaları, tüm hesaplar için ortak: SMTP kotası kayıt ve şifre
// e-postalarıyla paylaşılıyor, bildirim seli onları durdurmasın.
export const reportMailLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.fixedWindow(50, "1 d"),
  prefix: "rl:report:mail",
  analytics: true,
})

// ─── Sohbet paylaşımı ───

// Paylaşım oluşturma/güncelleme/kapatma, hesap başına (sohbet, sepet ve fiş
// ortak). Her paylaşım kaynağı okuyup temizlenmiş bir kopyasını yazar; tavan normal
// kullanımın çok üstünde, yalnız döngüyle tetiklenen yazmaları keser.
export const shareActionLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(30, "10 m"),
  prefix: "rl:share:action",
  analytics: true,
})

/** Paylaşım uçlarının hesap başı limiti; aşıldıysa true. */
export async function shareLimited(userId: string): Promise<boolean> {
  const { success } = await shareActionLimiter.limit(`user:${userId}`)
  return !success
}

/** Paylaşım limitinin açılmasına kalan saniye (429 Retry-After). */
export async function shareRetryAfter(userId: string): Promise<number> {
  const { reset } = await shareActionLimiter.getRemaining(`user:${userId}`)
  return Math.max(1, Math.ceil((reset - Date.now()) / 1000))
}

// Paylaşılan sayfalar (/paylasim/…), IP başına. Token 128 bit olduğundan
// tahminle bulunamaz; bu tavan DB'yi toplu taramaya karşı korur. Cömert:
// operatör NAT'ı arkasında çok sayıda telefon aynı IP'yi paylaşıyor.
export const shareViewLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(600, "1 m"),
  prefix: "rl:share:view",
  analytics: true,
})

// Paylaşılan sohbet/fiş görselleri (/paylasim/…/gorsel), IP başına.
// Sayfadan ayrı: bir sayfa 20 görsel çekebilir, sayfa limitini yemesin.
// Görsel ucu yeniden kodlama yapar (CPU); tavan bunu toplu çağrıya karşı da
// sınırlar.
export const shareImageLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(600, "1 m"),
  prefix: "rl:share:image",
  analytics: true,
})

// ─── E-posta/şifre kimlik doğrulama limiter'ları ───
// Bunlar proxy.ts değil, server action'lar içinde uygulanır (bkz.
// lib/security/action-rate-limit.ts). Derinlemesine savunma: DB `attempts`
// kolonları asıl sert limittir (Redis flush'a dayanıklı); aşağıdakiler yumuşak
// throttle katmanıdır.

// Şifreyle giriş. Aynı limiter iki ayrı anahtarla çağrılır: IP (loginAction) ve
// e-posta+IP (authorize; doğrudan /api/auth/callback/credentials POST'unu da
// kapsar). E-posta tek başına anahtar değil: öyle olsaydı adresi bilen herkes
// kovayı doldurup sahibinin doğru şifresini de reddettirebilirdi.
export const credentialsLoginLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "1 m"),
  prefix: "rl:auth:login",
  analytics: true,
})

// Hesap başına başarısız şifre tavanı (dağıtık tahmine karşı). Yalnız yanlış
// denemeler sayılır. Dolduğunda bu hesaba daha önce giriş yapılmamış IP'lerden
// gelen denemeler şifreye bakılmadan reddedilir; sahibin bilinen IP'si açık
// kalır (bkz. auth.ts authorize).
export const credentialsAccountLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(30, "15 m"),
  prefix: "rl:auth:login:account",
  analytics: true,
})

// Kayıt başlatma (e-posta doğrulama). IP başına.
export const registerLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(5, "10 m"),
  prefix: "rl:auth:register",
  analytics: true,
})

// E-posta gönderimi — e-posta başına sıkı tavan (posta kutusu spam'lenmesin).
export const emailSendLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(3, "10 m"),
  prefix: "rl:auth:email",
  analytics: true,
})

// E-posta gönderimi — IP başına (bir IP'nin toplu mail tetiklemesini keser).
export const emailSendIpLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "1 h"),
  prefix: "rl:auth:email:ip",
  analytics: true,
})

// Kod doğrulama denemeleri. Anahtar: e-posta veya tokenHash.
export const codeVerifyLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "1 m"),
  prefix: "rl:auth:code",
  analytics: true,
})

// 2FA kod denemeleri. Anahtar: pending tokenHash.
export const twoFactorLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(5, "1 m"),
  prefix: "rl:auth:2fa",
  analytics: true,
})

// 2FA kod denemeleri, hesap başına. Yeni pending_login açarak sayaç sıfırlanamaz.
export const twoFactorUserLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "15 m"),
  prefix: "rl:auth:2fa:user",
  analytics: true,
})

// Kod tahmini için GÜNLÜK tavan. Dakikalık limiterlar ve DB'deki kod başına
// deneme tavanı (attempts) yeni kod/pending istenerek sıfırlanabiliyor; uzun
// vadede 6 haneli bir kodun (TOTP, e-posta kodu) tahmin edilme olasılığını
// sınırlayan budur. Anahtar: `2fa:<userId>`, `reauth:<userId>`,
// `signup:<email>`. Meşru kullanıcı günde bunun çok altında kalır.
export const codeGuessDailyLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(30, "1 d"),
  prefix: "rl:auth:code:daily",
  analytics: true,
})

// Şifre değiştirme/belirleme. Anahtar: userId.
export const passwordChangeLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(5, "10 m"),
  prefix: "rl:auth:pwchange",
  analytics: true,
})

// ─── Geçiş anahtarı (WebAuthn) ───

// Giriş seçenekleri (challenge) üretimi, IP başına. Oturumsuz uç: her çağrı
// Redis'e 5 dk'lık bir challenge yazar; giriş modalı ~4 dk'da bir tazeler, bu
// tavan normal kullanımın çok üstünde, yalnız toplu üretimi keser.
export const passkeyOptionsLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(30, "1 m"),
  prefix: "rl:auth:passkey:options",
  analytics: true,
})

// Geçiş anahtarıyla giriş doğrulaması. İki anahtarla çağrılır: IP (action) ve
// credential ID (authorize; doğrudan /api/auth/callback/passkey POST'unu da kapsar).
export const passkeyLoginLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "1 m"),
  prefix: "rl:auth:passkey:login",
  analytics: true,
})

// Yeni geçiş anahtarı kaydı başlatma. Anahtar: userId.
export const passkeyRegisterLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "10 m"),
  prefix: "rl:auth:passkey:register",
  analytics: true,
})

// ─── MCP / OAuth (bkz. lib/oauth, lib/mcp) ───
// Anahtar kullanıcı ya da izin; barındırılan MCP istemcilerinin kullanıcıları aynı IP
// aralığından geldiği için IP yalnız kayıt ve yetkilendirme başlatmada kullanılır.

export const oauthRegisterLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "1 h"),
  prefix: "rl:oauth:register",
  analytics: true,
})

export const oauthAuthorizeLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(60, "1 m"),
  prefix: "rl:oauth:authorize",
  analytics: true,
})

// Önbellekte olmayan CIMD belgesi getirmeleri, hedef host başına.
export const oauthCimdFetchLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(10, "1 m"),
  prefix: "rl:oauth:cimd",
  analytics: true,
})

export const oauthTokenLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(30, "1 m"),
  prefix: "rl:oauth:token",
  analytics: true,
})

export const mcpGrantLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(120, "1 m"),
  prefix: "rl:mcp:grant",
  analytics: true,
})

// Kotalı araçlarda döngü kırıcı.
export const mcpMeteredBurstLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(3, "1 m"),
  prefix: "rl:mcp:metered",
  analytics: true,
})

export const mcpCatalogLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(30, "1 m"),
  prefix: "rl:mcp:catalog",
  analytics: true,
})

export const mcpCatalogDailyLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.fixedWindow(MCP_CATALOG_DAILY_LIMIT, "1 d"),
  prefix: "rl:mcp:catalog:daily",
  analytics: true,
})

export const mcpWriteLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(30, "1 m"),
  prefix: "rl:mcp:write",
  analytics: true,
})

export const mcpReadLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(60, "1 m"),
  prefix: "rl:mcp:read",
  analytics: true,
})

// Nominatim'i korur (konum_ayarla, yakindaki_marketler).
export const mcpLocationLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.slidingWindow(5, "1 m"),
  prefix: "rl:mcp:location",
  analytics: true,
})

export const mcpLocationDailyLimiter = new Ratelimit({
  redis,
  limiter: Ratelimit.fixedWindow(20, "1 d"),
  prefix: "rl:mcp:location:daily",
  analytics: true,
})
