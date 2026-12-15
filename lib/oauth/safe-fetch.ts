import "server-only"
import { lookup as dnsLookup, type LookupAddress } from "node:dns"
import { request } from "node:https"
import { isIP } from "node:net"

// SSRF korumalı JSON getirme (CIMD belgeleri). IP kontrolü bağlanılan adrese
// yapılır (lookup kancası): DNS rebinding ile iç ağa sızılamaz.

const MAX_BYTES = 5 * 1024
const TIMEOUT_MS = 3000

function ipv4Private(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number)
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  )
}

export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip)
  if (v === 4) return ipv4Private(ip)
  if (v !== 6) return true
  const lower = ip.toLowerCase()
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
  if (mapped) return ipv4Private(mapped[1])
  return (
    lower === "::" ||
    lower === "::1" ||
    lower.startsWith("fc") ||
    lower.startsWith("fd") ||
    lower.startsWith("fe8") ||
    lower.startsWith("fe9") ||
    lower.startsWith("fea") ||
    lower.startsWith("feb") ||
    lower.startsWith("ff")
  )
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void

function guardedLookup(
  hostname: string,
  options: object,
  callback: LookupCallback,
): void {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "")
    const list = addresses as LookupAddress[]
    if (list.length === 0 || list.some((a) => isPrivateAddress(a.address))) {
      return callback(Object.assign(new Error("blocked_address"), { code: "EBLOCKED" }), "")
    }
    const wantsAll = (options as { all?: boolean }).all
    if (wantsAll) return callback(null, list)
    callback(null, list[0].address, list[0].family)
  })
}

export async function fetchPublicJson(rawUrl: string): Promise<unknown> {
  const url = new URL(rawUrl)
  if (url.protocol !== "https:" || url.username || url.password || url.port) {
    throw new Error("insecure_url")
  }
  if (isIP(url.hostname.replace(/^\[|\]$/g, ""))) throw new Error("ip_literal")

  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: "GET",
        headers: { Accept: "application/json", "User-Agent": "Sepet-OAuth/1.0" },
        lookup: guardedLookup as never,
        timeout: TIMEOUT_MS,
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume()
          return reject(new Error(`status_${res.statusCode}`))
        }
        let size = 0
        const chunks: Buffer[] = []
        res.on("data", (chunk: Buffer) => {
          size += chunk.length
          if (size > MAX_BYTES) {
            req.destroy(new Error("too_large"))
            return
          }
          chunks.push(chunk)
        })
        res.on("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")))
          } catch {
            reject(new Error("invalid_json"))
          }
        })
        res.on("error", reject)
      },
    )
    // `timeout` her veri parçasında sıfırlanır; yavaş akıtan sunucuya karşı toplam süre sınırı.
    const deadline = setTimeout(() => req.destroy(new Error("timeout")), TIMEOUT_MS)
    req.on("close", () => clearTimeout(deadline))
    req.on("timeout", () => req.destroy(new Error("timeout")))
    req.on("error", reject)
    req.end()
  })
}
