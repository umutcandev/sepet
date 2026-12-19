import { test } from "node:test"
import assert from "node:assert/strict"

import { resolveActor, type ActorDeps } from "./actor-core"
import { isAppUserAgent, parseDeviceLabel } from "./device"
import { apiLimiterFor, rateLimitKey } from "@/lib/security/api-limits"
import { expectedResource, parseLoginMethod } from "@/lib/oauth/first-party"
import { APP_API_RESOURCE, MCP_RESOURCE } from "@/lib/oauth/config"

process.env.AUTH_SECRET ??= "test-secret"
process.env.UPSTASH_REDIS_REST_URL ??= "https://example.upstash.io"
process.env.UPSTASH_REDIS_REST_TOKEN ??= "test"
process.env.DATABASE_URL ??= "postgres://u:p@localhost/db"

const req = (headers: Record<string, string> = {}) => ({ headers: new Headers(headers) })

const deps = (over: Partial<ActorDeps> = {}): ActorDeps => ({
  verifyBearer: async (t) => (t === "sp_at_ok" ? { userId: "u1", grantId: "g1", sessionId: "s1" } : null),
  cookieSession: async () => ({ userId: "u2", sid: "web-sid" }),
  ...over,
})

test("requireActor: Bearer önce gelir, cihaz oturumu taşınır", async () => {
  const a = await resolveActor(req({ authorization: "Bearer sp_at_ok" }), deps())
  assert.equal(a?.via, "bearer")
  assert.equal(a?.userId, "u1")
  assert.equal(a?.sessionId, "s1")
  assert.equal(a?.ctx.source, "web")
})

test("requireActor: geçersiz Bearer çereze düşmez", async () => {
  const a = await resolveActor(req({ authorization: "Bearer sp_at_mcp" }), deps())
  assert.equal(a, null)
})

test("requireActor: Bearer yoksa çerez oturumu, o da yoksa null", async () => {
  const a = await resolveActor(req(), deps())
  assert.equal(a?.via, "cookie")
  assert.equal(a?.sessionId, "web-sid")
  assert.equal(await resolveActor(req(), deps({ cookieSession: async () => null })), null)
})

test("acceptAccess: kaynak ayrımı ve kapatılmış oturum", async () => {
  const { acceptAccess } = await import("@/lib/oauth/access")
  const app = "https://www.trysepet.com/api"
  const mcp = "https://mcp.trysepet.com/mcp"
  assert.ok(acceptAccess({ resource: app, sessionId: "s1" }, app, true))
  assert.ok(!acceptAccess({ resource: mcp, sessionId: null }, app, true), "MCP token'ı uygulama API'sinde geçmez")
  assert.ok(!acceptAccess({ resource: app, sessionId: "s1" }, mcp, true), "uygulama token'ı MCP'de geçmez")
  assert.ok(!acceptAccess({ resource: app, sessionId: "s1" }, app, false), "iptal edilmiş oturum")
  assert.ok(acceptAccess({ resource: mcp, sessionId: null }, mcp, false), "MCP'de oturum yok")
})

test("first_party: yalnız mobil API kaynağı; MCP istemcisi yalnız MCP", () => {
  assert.equal(expectedResource("sepet-android"), APP_API_RESOURCE)
  assert.equal(expectedResource("sp_dcr_abc"), MCP_RESOURCE)
  assert.equal(expectedResource("https://claude.ai/oauth/client.json"), MCP_RESOURCE)
  assert.notEqual(APP_API_RESOURCE, MCP_RESOURCE)
  assert.equal(parseLoginMethod("google"), "google")
  assert.equal(parseLoginMethod("facebook"), null)
})

test("uygulama yetkilendirmesi: eski web oturumu kapatılmaz, yeniden doğrulama istenir", async () => {
  const { firstPartyDecision } = await import("@/lib/oauth/first-party")
  const now = Date.parse("2026-12-19T12:00:00Z")
  const ago = (min: number) => new Date(now - min * 60_000)
  assert.equal(firstPartyDecision({ webSessionCreatedAt: ago(2), sudo: false, promptLogin: false, now }), "code")
  assert.equal(firstPartyDecision({ webSessionCreatedAt: ago(60), sudo: true, promptLogin: false, now }), "code")
  assert.equal(firstPartyDecision({ webSessionCreatedAt: ago(60), sudo: false, promptLogin: false, now }), "reauth")
  assert.equal(firstPartyDecision({ webSessionCreatedAt: ago(2), sudo: true, promptLogin: true, now }), "login")
  assert.equal(firstPartyDecision({ webSessionCreatedAt: null, sudo: false, promptLogin: false, now }), "login")
})

test("prompt=login: başka siteden gelen yönlendirme çerezi sildiremez", async () => {
  const { trustedPromptLogin } = await import("@/lib/oauth/first-party")
  assert.ok(trustedPromptLogin("login", "none"), "uygulamanın açtığı Custom Tab")
  assert.ok(trustedPromptLogin("login", "same-origin"), "yeniden doğrulamada vazgeç")
  assert.ok(trustedPromptLogin("login", null), "Sec-Fetch göndermeyen tarayıcı")
  assert.ok(!trustedPromptLogin("login", "cross-site"))
  assert.ok(!trustedPromptLogin("login", "same-site"))
  assert.ok(!trustedPromptLogin(null, "none"))
  assert.ok(!trustedPromptLogin("consent", "none"))
})

test("proxy Bearer dalı: başlık → token doğrula → hız sınırı anahtarı", async () => {
  const { bearerToken } = await import("./actor-core")
  const { bearerLimitUser } = await import("@/lib/security/api-limits")
  const lookups: string[] = []
  const deps = (over: Partial<Parameters<typeof bearerLimitUser>[1]> = {}) => ({
    wellFormed: (t: string) => t.startsWith("sp_at_"),
    cached: async (t: string) => (t === "sp_at_cached" ? "u1" : null),
    allowLookup: async () => true,
    lookup: async (t: string) => {
      lookups.push(t)
      return t === "sp_at_db" ? "u2" : null
    },
    ...over,
  })
  const key = async (headers: Record<string, string>, d = deps()) =>
    rateLimitKey(await bearerLimitUser(bearerToken(req(headers)), d), "1.2.3.4")

  assert.equal(await key({ authorization: "Bearer sp_at_cached" }), "user:u1", "önbellekteki token")
  assert.equal(await key({ authorization: "Bearer sp_at_db" }), "user:u2", "DB'de doğrulanan token")
  assert.equal(await key({ authorization: "Bearer sp_at_mcp" }), "ip:1.2.3.4", "MCP/geçersiz token çerez/IP yoluna düşer")
  assert.equal(await key({ authorization: "Bearer junk" }), "ip:1.2.3.4", "biçimsiz token DB'ye gitmez")
  assert.ok(!lookups.includes("junk"))
  assert.equal(await key({}), "ip:1.2.3.4", "Bearer yok")
  assert.equal(
    await key({ authorization: "Bearer sp_at_db" }, deps({ allowLookup: async () => false })),
    "ip:1.2.3.4",
    "IP sınırı dolunca DB'ye gidilmez",
  )
  assert.equal(
    await key({ authorization: "Bearer sp_at_db" }, deps({ lookup: async () => Promise.reject(new Error("db")) })),
    "ip:1.2.3.4",
    "doğrulama hatası isteği düşürmez",
  )
})

test("hız sınırı: kalem seçimi ürün aramasıyla aynı sınırlayıcıda", () => {
  assert.equal(apiLimiterFor("/api/v1/conversations/0b6f1a52-6a77-4c9e-9a51-2f7a4f0c1d2e/selection"), "products")
  assert.equal(apiLimiterFor("/api/v1/conversations/x/stop"), "apiV1")
})

test("parseDeviceLabel: uygulama User-Agent'ı", () => {
  const ua = "Sepet/1.0.0 (Android 16; samsung SM-A546B)"
  assert.ok(isAppUserAgent(ua))
  assert.equal(parseDeviceLabel(ua), "Sepet uygulaması · samsung SM-A546B · Android 16")
  assert.equal(parseDeviceLabel("Sepet/1.2.3-beta (Android 15; Google Pixel 8)"), "Sepet uygulaması · Google Pixel 8 · Android 15")
  assert.equal(
    parseDeviceLabel("Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36"),
    "Chrome · Android",
  )
  assert.equal(parseDeviceLabel("okhttp/4.12.0"), null)
})

test("hız sınırı: Bearer isteği kullanıcı anahtarıyla, yollar doğru sınırlayıcıda", () => {
  assert.equal(rateLimitKey("u1", "1.2.3.4"), "user:u1")
  assert.equal(rateLimitKey(null, "1.2.3.4"), "ip:1.2.3.4")
  assert.equal(apiLimiterFor("/api/v1/uploads/receipt"), "receiptUpload")
  assert.equal(apiLimiterFor("/api/v1/uploads/receipt/abc/complete"), "receiptUpload")
  assert.equal(apiLimiterFor("/api/v1/uploads/avatar"), "avatarUpload")
  assert.equal(apiLimiterFor("/api/v1/location"), "location")
  assert.equal(apiLimiterFor("/api/v1/me"), "apiV1")
  assert.equal(apiLimiterFor("/api/products/search"), "products")
  assert.equal(apiLimiterFor("/api/assistant/chat"), "assistant")
  assert.equal(apiLimiterFor("/api/v1x"), null)
  assert.equal(apiLimiterFor("/api/mcp"), null)
})
