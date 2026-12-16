import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash, randomBytes } from "node:crypto"

import { isValidChallenge, s256, verifyPkce } from "./pkce"
import { buildRedirect, parseRedirectUri, redirectMatches } from "./redirect"
import { parseScopes } from "./config"

process.env.AUTH_SECRET ??= "test-secret"
process.env.UPSTASH_REDIS_REST_URL ??= "https://example.upstash.io"
process.env.UPSTASH_REDIS_REST_TOKEN ??= "test"
process.env.DATABASE_URL ??= "postgres://u:p@localhost/db"

test("PKCE S256: doğru verifier geçer, yanlışı ve kısa olanı geçmez", () => {
  const verifier = randomBytes(32).toString("base64url")
  const challenge = createHash("sha256").update(verifier).digest("base64url")
  assert.equal(s256(verifier), challenge)
  assert.ok(isValidChallenge(challenge))
  assert.ok(verifyPkce(verifier, challenge))
  assert.ok(!verifyPkce(verifier + "x", challenge))
  assert.ok(!verifyPkce("kisa", challenge))
  assert.ok(!verifyPkce(undefined, challenge))
  assert.ok(!isValidChallenge("plain-challenge"))
})

test("redirect URI: https, loopback ve uygulama şeması kabul; tehlikeliler red", () => {
  assert.ok(parseRedirectUri("https://claude.ai/api/mcp/auth_callback"))
  assert.ok(parseRedirectUri("http://127.0.0.1:33418/callback"))
  assert.ok(parseRedirectUri("cursor://anysphere.cursor-retrieval/oauth/callback"))
  assert.equal(parseRedirectUri("http://evil.example/cb"), null)
  assert.equal(parseRedirectUri("javascript:alert(1)"), null)
  assert.equal(parseRedirectUri("data:text/html,x"), null)
  assert.equal(parseRedirectUri("https://claude.ai/cb#frag"), null)
})

test("redirect eşleşmesi birebir; loopback'te yalnız port serbest", () => {
  const reg = ["https://claude.ai/api/mcp/auth_callback", "http://127.0.0.1/callback"]
  assert.ok(redirectMatches(reg, "https://claude.ai/api/mcp/auth_callback"))
  assert.ok(!redirectMatches(reg, "https://claude.ai/api/mcp/auth_callback/"))
  assert.ok(!redirectMatches(reg, "https://claude.ai.evil.com/api/mcp/auth_callback"))
  assert.ok(redirectMatches(reg, "http://127.0.0.1:51234/callback"))
  assert.ok(!redirectMatches(reg, "http://127.0.0.1:51234/other"))
  assert.ok(!redirectMatches(reg, "http://localhost:51234/callback"))
})

test("yetkilendirme yanıtı iss ve state taşır", () => {
  const url = new URL(
    buildRedirect("https://claude.ai/cb?x=1", { code: "abc", state: "s1", iss: "https://www.trysepet.com" }),
  )
  assert.equal(url.searchParams.get("x"), "1")
  assert.equal(url.searchParams.get("code"), "abc")
  assert.equal(url.searchParams.get("state"), "s1")
  assert.equal(url.searchParams.get("iss"), "https://www.trysepet.com")
})

test("kapsamlar: bilinmeyenler atılır, boşsa hepsi", () => {
  assert.deepEqual(parseScopes("prices bogus data.read"), ["prices", "data.read"])
  assert.equal(parseScopes("").length, 6)
})

test("SSRF: özel ve yerel adresler engellenir", async () => {
  const { isPrivateAddress } = await import("./safe-fetch")
  for (const ip of ["127.0.0.1", "10.0.0.5", "172.16.3.4", "192.168.1.1", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.1", "0.0.0.0", "100.64.0.1"]) {
    assert.ok(isPrivateAddress(ip), ip)
  }
  for (const ip of ["8.8.8.8", "104.18.0.1", "2606:4700::1"]) assert.ok(!isPrivateAddress(ip), ip)
})

test("imzalı kayıt kimliği: tür, imza ve kurcalama kontrolü", async () => {
  const { encodeRecordId, decodeRecordId } = await import("@/lib/mcp/ids")
  const conv = "8b9a2c1e-1111-4222-8333-944455556666"
  const id = encodeRecordId("f", conv, "tool_ABC-1")
  assert.deepEqual(decodeRecordId("f", id), { conversationId: conv, toolCallId: "tool_ABC-1" })
  assert.equal(decodeRecordId("k", id), null)
  const [body, sig] = id.split(".")
  const forged = Buffer.from(`f.${conv.replace("8b", "9b")}.tool_ABC-1`).toString("base64url")
  assert.equal(decodeRecordId("f", `${forged}.${sig}`), null)
  assert.equal(decodeRecordId("f", `${body}.AAAA`), null)
})
