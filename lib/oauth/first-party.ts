import { APP_API_RESOURCE, ISSUER, MCP_RESOURCE, type Scope } from "./config"

// Kayıt kodda: redirect adresi ortamın ISSUER'ından türer.
export type FirstPartyClient = {
  clientId: string
  name: string
  redirectUris: string[]
  scopes: Scope[]
  resource: string
}

export const ANDROID_CLIENT_ID = "sepet-android"

const ANDROID_SCOPES: Scope[] = [
  "prices",
  "account.read",
  "account.write",
  "data.read",
  "data.write",
  "offline_access",
]

export function firstPartyClient(clientId: string): FirstPartyClient | null {
  if (clientId !== ANDROID_CLIENT_ID) return null
  return {
    clientId: ANDROID_CLIENT_ID,
    name: "Sepet uygulaması",
    redirectUris: [`${ISSUER}/oauth/android`],
    scopes: ANDROID_SCOPES,
    resource: APP_API_RESOURCE,
  }
}

const FRESH_LOGIN_MS = 10 * 60_000

/**
 * prompt=login çerezi temizler: yalnız uygulamanın açtığı sekmeden (none), kendi sayfamızdan
 * (same-origin) ya da Sec-Fetch göndermeyen tarayıcıdan gelirse. Başka site kullanıcıyı çıkaramaz.
 */
export function trustedPromptLogin(prompt: string | null, secFetchSite: string | null): boolean {
  if (prompt !== "login") return false
  return secFetchSite === null || secFetchSite === "none" || secFetchSite === "same-origin"
}

/**
 * Uygulama yetkilendirmesi: taze oturuma kod, eski oturuma yeniden doğrulama, oturumsuz ya da
 * prompt=login isteğine giriş. Açık oturumu kapatan bir sonuç yok (oturum kapatma CSRF'i).
 */
export function firstPartyDecision(input: {
  webSessionCreatedAt: Date | null
  sudo: boolean
  promptLogin: boolean
  now?: number
}): "code" | "reauth" | "login" {
  if (!input.webSessionCreatedAt || input.promptLogin) return "login"
  const age = (input.now ?? Date.now()) - input.webSessionCreatedAt.getTime()
  return age < FRESH_LOGIN_MS || input.sudo ? "code" : "reauth"
}

export type LoginMethod = "google" | "email"

export function parseLoginMethod(raw: string | null | undefined): LoginMethod | null {
  return raw === "google" || raw === "email" ? raw : null
}

/** İstemcinin isteyebileceği tek kaynak: birinci taraf → mobil API, diğerleri → MCP. */
export function expectedResource(clientId: string): string {
  return firstPartyClient(clientId)?.resource ?? MCP_RESOURCE
}
