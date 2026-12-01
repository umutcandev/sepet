import { createHmac } from "node:crypto"
import type { z } from "zod"

import { ErrorEnvelopeSchema, type ErrorCode, type Lane } from "./schemas"
import { authorizationHeader } from "./token"

/**
 * Kiler HTTP istemcisi. Retry, hız sınırı ve cache Kiler'dedir; Sepet hata
 * zarfı aldığında tekrar denemez. İstisnalar: bağlantı hiç kurulamazsa bir
 * kez (uçların hepsi yan etkisiz okumadır) ve search-batch'te zaman aşımına
 * uğrayan anahtarlar (bkz. api.ts).
 *
 * KILER_TOKEN yalnız sunucuda okunur; tarayıcıya, loglara ve URL'lere yazılmaz.
 */

/** Kiler'in hata kodları + zarf gelmeyen durumlar için istemci tarafı kodlar. */
export type KilerErrorCode =
  | ErrorCode
  | "kiler_unreachable"
  | "kiler_timeout"
  | "bad_response"

export class KilerError extends Error {
  constructor(
    readonly code: KilerErrorCode,
    readonly status: number,
    readonly requestId: string | null
  ) {
    super(`Kiler ${code} status=${status} requestId=${requestId ?? "-"}`)
    this.name = "KilerError"
  }
}

export type CallOptions = {
  /** Kalan süre (ms). Kiler bütçesini min(uç tavanı, deadline − 1 sn) alır. */
  deadlineMs: number
  lane?: Lane
  /** Kullanıcı kimliği. Kiler'e yalnız HMAC'i gider (toplu şeritte adil sıra). */
  userId?: string
  signal?: AbortSignal
}

function config(): { url: string; token: string } {
  const url = process.env.KILER_URL
  const token = process.env.KILER_TOKEN
  if (!url || !token) throw new Error("KILER_URL / KILER_TOKEN is not set")
  // Kök adres olmalı (yollar /v1/... ile başlar) ve üretimde token düz HTTP'de
  // gitmemeli.
  const base = URL.canParse(url) ? new URL(url) : null
  if (
    !base ||
    base.pathname !== "/" ||
    base.search ||
    (base.protocol !== "https:" && process.env.NODE_ENV === "production")
  ) {
    throw new Error("KILER_URL must be an https origin without a path")
  }
  return { url: base.origin, token }
}

function clientId(token: string, userId: string): string {
  return createHmac("sha256", token)
    .update(`client:${userId}`)
    .digest("base64url")
    .slice(0, 32)
}

export async function kilerFetch(
  method: "GET" | "POST",
  path: string,
  body: unknown,
  opts: CallOptions
): Promise<Response> {
  const { url, token } = config()
  const deadlineMs = Math.max(1, Math.floor(opts.deadlineMs))
  const text = body === undefined ? undefined : JSON.stringify(body)
  const headers: Record<string, string> = {
    ...authorizationHeader(token),
    "X-Kiler-Deadline": String(deadlineMs),
  }
  if (text) headers["Content-Type"] = "application/json"
  if (opts.lane) headers["X-Kiler-Lane"] = opts.lane
  if (opts.userId) headers["X-Kiler-Client"] = clientId(token, opts.userId)

  // İstemci zaman aşımı deadline + 2 sn: Kiler bütçesi dolunca elindekini
  // (bayat kopya, kısmi sonuç) döndürmeye vakit bulsun. Kullanıcı durdurursa
  // çağrı da iptal olur.
  const timeout = AbortSignal.timeout(deadlineMs + 2_000)
  const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout

  for (let attempt = 0; ; attempt++) {
    try {
      return await fetch(`${url}${path}`, {
        method,
        headers,
        body: text,
        signal,
        cache: "no-store",
        // Token yönlendirmeyle başka bir adrese taşınmasın.
        redirect: "error",
      })
    } catch (err) {
      if (opts.signal?.aborted) throw err
      if (timeout.aborted) throw new KilerError("kiler_timeout", 0, null)
      if (attempt === 0) continue
      throw new KilerError("kiler_unreachable", 0, null)
    }
  }
}

/** Başarısız cevabın hata zarfı; zarf yoksa (ör. platformun HTML 504'ü) `bad_response`. */
export async function kilerErrorOf(res: Response): Promise<KilerError> {
  const json = await res.json().catch(() => undefined)
  const env = ErrorEnvelopeSchema.safeParse(json)
  return new KilerError(
    env.success ? env.data.error.code : "bad_response",
    res.status,
    res.headers.get("x-request-id")
  )
}

/** JSON uçları. Şemaya uymayan cevap `bad_response`. */
export async function kilerJson<T>(
  method: "GET" | "POST",
  path: string,
  body: unknown,
  schema: z.ZodType<T>,
  opts: CallOptions
): Promise<T> {
  const res = await kilerFetch(method, path, body, opts)
  if (!res.ok) throw await kilerErrorOf(res)
  const parsed = schema.safeParse(await res.json().catch(() => undefined))
  if (!parsed.success) {
    throw new KilerError(
      "bad_response",
      res.status,
      res.headers.get("x-request-id")
    )
  }
  return parsed.data
}

/** NDJSON akışını satır satır okur. Okunamayan satır akışı keser. */
export async function* kilerLines(res: Response): AsyncGenerator<unknown> {
  if (!res.body) return
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  const parse = (line: string) => {
    try {
      return JSON.parse(line) as unknown
    } catch {
      throw new KilerError(
        "bad_response",
        res.status,
        res.headers.get("x-request-id")
      )
    }
  }
  let buf = ""
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buf += value
      let i: number
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (line) yield parse(line)
      }
    }
    if (buf.trim()) yield parse(buf.trim())
  } finally {
    reader.cancel().catch(() => {})
  }
}

/** API route'larının Kiler hatasına verdiği HTTP durumu. */
export function routeStatusOf(err: unknown): number {
  if (!(err instanceof KilerError)) return 502
  switch (err.code) {
    case "bad_request":
      return 400
    case "not_found":
      return 404
    case "rate_limited":
      return 429
    case "upstream_blocked":
    case "upstream_unavailable":
      return 503
    case "upstream_timeout":
      return 504
    // Token/yapılandırma hatası: kullanıcının değil bizim sorunumuz.
    case "auth_invalid":
      return 500
    default:
      return 502
  }
}
