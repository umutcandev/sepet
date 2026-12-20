// Staging için sepet-android token'ı: pnpm staging:token
// STAGING_URL (ör. https://staging.trysepet.com) ortamın NEXT_PUBLIC_SITE_URL'i olmalı.
// Adresi web oturumu açık bir tarayıcıda aç; /oauth/android sayfasına düşünce adres çubuğundaki URL'i yapıştır.
import { createHash, randomBytes } from "node:crypto"
import { createInterface } from "node:readline/promises"

const base = (process.env.STAGING_URL ?? "").replace(/\/+$/, "")
if (!base) {
  console.error("STAGING_URL gerekli")
  process.exit(1)
}

const b64url = (b: Buffer) => b.toString("base64url")
const verifier = b64url(randomBytes(32))
const challenge = b64url(createHash("sha256").update(verifier).digest())
const state = b64url(randomBytes(12))
const redirectUri = `${base}/oauth/android`

const authorize = new URL("/oauth/authorize", base)
for (const [k, v] of Object.entries({
  response_type: "code",
  client_id: "sepet-android",
  redirect_uri: redirectUri,
  code_challenge: challenge,
  code_challenge_method: "S256",
  state,
  resource: `${base}/api`,
  scope: "prices account.read account.write data.read data.write offline_access",
})) {
  authorize.searchParams.set(k, v)
}

console.log(`\nTarayıcıda aç:\n${authorize}\n`)
const rl = createInterface({ input: process.stdin, output: process.stdout })
const pasted = (await rl.question("Dönüş adresi (ya da yalnız code): ")).trim()
rl.close()

const returned = pasted.startsWith("http") ? new URL(pasted).searchParams : new URLSearchParams({ code: pasted, state })
if (returned.get("state") !== state) {
  console.error("state uyuşmuyor")
  process.exit(1)
}

const res = await fetch(`${base}/oauth/token`, {
  method: "POST",
  headers: {
    "content-type": "application/x-www-form-urlencoded",
    "user-agent": "Sepet/0.0.0 (Android 16; staging script)",
  },
  body: new URLSearchParams({
    grant_type: "authorization_code",
    code: returned.get("code") ?? "",
    code_verifier: verifier,
    client_id: "sepet-android",
    redirect_uri: redirectUri,
    resource: `${base}/api`,
  }),
})
const body = await res.json()
if (!res.ok) {
  console.error(res.status, body)
  process.exit(1)
}
console.log(`\nSEPET_TOKEN=${body.access_token}\nSEPET_REFRESH_TOKEN=${body.refresh_token}`)
