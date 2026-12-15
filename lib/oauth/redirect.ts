// Redirect URI kuralları: https, loopback http (port serbest, RFC 8252) ya da
// yerel uygulama şeması (cursor://). Kayıtlı değerle birebir eşleşme şart.

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"])
const BLOCKED_SCHEMES = new Set(["javascript:", "data:", "file:", "vbscript:", "blob:", "about:"])

export function isLoopback(url: URL): boolean {
  return url.protocol === "http:" && LOOPBACK_HOSTS.has(url.hostname)
}

export function parseRedirectUri(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw.length > 2048) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.hash) return null
  if (BLOCKED_SCHEMES.has(url.protocol)) return null
  if (url.protocol === "https:") return url
  if (url.protocol === "http:") return isLoopback(url) ? url : null
  // Yerel uygulama şeması (ör. cursor:, vscode:).
  return /^[a-z][a-z0-9+.-]*:$/.test(url.protocol) ? url : null
}

/** Loopback'te port yok sayılır; diğerlerinde tam eşleşme. */
export function redirectMatches(registered: readonly string[], requested: string): boolean {
  const req = parseRedirectUri(requested)
  if (!req) return false
  return registered.some((r) => {
    if (r === requested) return true
    const reg = parseRedirectUri(r)
    if (!reg || !isLoopback(reg) || !isLoopback(req)) return false
    return (
      reg.hostname === req.hostname &&
      reg.pathname === req.pathname &&
      reg.search === req.search
    )
  })
}

/** Yetkilendirme yanıtı: code/error + state + iss (RFC 9207). */
export function buildRedirect(
  redirectUri: string,
  params: Record<string, string | undefined>,
): string {
  const url = new URL(redirectUri)
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined) url.searchParams.set(k, v)
  }
  return url.toString()
}
