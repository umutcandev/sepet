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

export type LoginMethod = "google" | "email"

export function parseLoginMethod(raw: string | null | undefined): LoginMethod | null {
  return raw === "google" || raw === "email" ? raw : null
}

/** İstemcinin isteyebileceği tek kaynak: birinci taraf → mobil API, diğerleri → MCP. */
export function expectedResource(clientId: string): string {
  return firstPartyClient(clientId)?.resource ?? MCP_RESOURCE
}
