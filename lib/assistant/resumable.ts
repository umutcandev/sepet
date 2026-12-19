import "server-only"
import { after } from "next/server"
import { Redis } from "@upstash/redis"
import {
  createResumableStreamContext,
  type Publisher,
  type ResumableStreamContext,
  type Subscriber,
} from "resumable-stream/generic"

import { redis } from "@/lib/redis"
import { logError } from "@/lib/ai/telemetry"

// Upstash REST pub/sub (SSE) üzerinden: TCP Redis gerekmez.

type UpstashSubscriber = ReturnType<Redis["subscribe"]>

const KEY_PREFIX = "sepet:rs"
const SUBSCRIBE_CONFIRM_MS = 3000

// Mesajlar SSE çerçevesi (satır sonu, virgül, JSON) taşır; REST'in SSE'sinde bozulmasın diye base64.
const encode = (s: string) => Buffer.from(s, "utf8").toString("base64")
const decode = (s: string) => Buffer.from(s, "base64").toString("utf8")

function rawClient(): Redis {
  return new Redis({
    url: process.env.UPSTASH_REDIS_REST_URL!,
    token: process.env.UPSTASH_REDIS_REST_TOKEN!,
    automaticDeserialization: false,
  })
}

function adapters(): { publisher: Publisher; subscriber: Subscriber } {
  const raw = rawClient()
  const subs = new Map<string, UpstashSubscriber>()
  return {
    publisher: {
      connect: async () => {},
      // Kütüphane reddedilen publish'te okuma döngüsünü bırakır: akış maxDuration'a kadar asılı kalırdı.
      publish: (channel, message) =>
        raw.publish(channel, encode(message)).catch((err) => {
          logError("[resumable] publish failed", err)
          return 0
        }),
      // Üretici tarafında set/subscribe/unsubscribe reddedilirse kütüphane streamDoneResolver'ı hiç
      // çağırmaz ve after() fonksiyonu maxDuration'a kadar açık tutar: hatalar loglanıp yutulur.
      set: (key, value, options) =>
        (options?.EX ? raw.set(key, value, { ex: options.EX }) : raw.set(key, value)).catch(
          (err) => {
            logError("[resumable] set failed", err)
            return null
          },
        ),
      get: (key) => raw.get<string>(key),
      incr: (key) => raw.incr(key),
    },
    subscriber: {
      connect: async () => {},
      // Abonelik doğrulanmadan dönülmez: aksi halde hemen ardından yayınlanan istek kaybolur.
      subscribe: async (channel, callback) => {
        const sub = raw.subscribe<string>(channel)
        subs.set(channel, sub)
        sub.on("message", ({ message }) => {
          try {
            void Promise.resolve(callback(decode(String(message)))).catch((err) =>
              logError("[resumable] subscriber callback failed", err),
            )
          } catch (err) {
            logError("[resumable] subscriber callback failed", err)
          }
        })
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, SUBSCRIBE_CONFIRM_MS)
          sub.on("subscribe", () => {
            clearTimeout(timer)
            resolve()
          })
          sub.on("error", (err) => {
            clearTimeout(timer)
            logError("[resumable] subscribe failed", err)
            resolve()
          })
        })
      },
      unsubscribe: async (channel) => {
        const sub = subs.get(channel)
        subs.delete(channel)
        await sub?.unsubscribe().catch((err) => logError("[resumable] unsubscribe failed", err))
      },
    },
  }
}

// Ack penceresi Upstash aboneliğinin doğrulanmasını da kapsar (patches/resumable-stream).
const ACK_TIMEOUT_MS = SUBSCRIBE_CONFIRM_MS + 2000
let shared: ResumableStreamContext | null = null

function context(): ResumableStreamContext {
  shared ??= createResumableStreamContext({
    keyPrefix: KEY_PREFIX,
    waitUntil: after,
    ackTimeoutMs: ACK_TIMEOUT_MS,
    ...adapters(),
  })
  return shared
}

/** Başarısızsa kopya boşaltılır: okunmayan tee dalı bellekte birikirdi. */
export function persistStream(streamId: string, stream: ReadableStream<string>): void {
  void (async () => {
    try {
      await context().createNewResumableStream(streamId, () => stream)
    } catch (err) {
      logError("[resumable] stream persist failed", err)
      await stream.pipeTo(new WritableStream()).catch(() => {})
    }
  })()
}

export type ResumeResult =
  | { kind: "stream"; stream: ReadableStream<string> }
  | { kind: "done" }
  /** Akış henüz Redis'e yazılmadı (tur yeni başlıyor) ya da üretici yanıt vermedi. */
  | { kind: "pending" }

export async function resumeStream(streamId: string): Promise<ResumeResult> {
  try {
    const stream = await context().resumeExistingStream(streamId)
    if (stream === null) return { kind: "done" }
    if (!stream) return { kind: "pending" }
    return { kind: "stream", stream }
  } catch (err) {
    logError("[resumable] resume failed", err)
    return { kind: "pending" }
  }
}

// Yanıtı kaybeden uygulama aynı mesajı yeniden gönderirse ikinci tur açılmaz.

const MESSAGE_TTL_S = 10 * 60
const messageKey = (userId: string, id: string) => `chat:msg:${userId}:${id}`

export type MessageClaim = { ok: true } | { ok: false; conversationId: string | null }

export async function claimMessage(
  userId: string,
  id: string,
  conversationId: string | undefined,
): Promise<MessageClaim> {
  const key = messageKey(userId, id)
  const set = await redis
    .set(key, conversationId ?? "-", { nx: true, ex: MESSAGE_TTL_S })
    .catch(() => "OK")
  if (set) return { ok: true }
  const prev = await redis.get<string>(key).catch(() => null)
  return { ok: false, conversationId: prev && prev !== "-" ? String(prev) : null }
}

export async function bindMessage(userId: string, id: string, conversationId: string): Promise<void> {
  await redis.set(messageKey(userId, id), conversationId, { xx: true, ex: MESSAGE_TTL_S }).catch(() => {})
}

/** Tur bizim hatamızla düştü: aynı mesaj yeniden denenebilsin. */
export async function releaseMessage(userId: string, id: string): Promise<void> {
  await redis.del(messageKey(userId, id)).catch(() => {})
}

// Tur başka bir fonksiyon örneğinde çalışıyor olabilir: durdurma işareti Redis'te.

const STOP_TTL_S = 5 * 60
const STOP_POLL_MS = 1000
const stopKey = (streamId: string) => `chat:stop:${streamId}`

export async function requestStop(streamId: string): Promise<void> {
  await redis.set(stopKey(streamId), 1, { ex: STOP_TTL_S })
}

export function watchStop(streamId: string, controller: AbortController): () => void {
  let active = true
  const tick = async () => {
    if (!active || controller.signal.aborted) return
    const flagged = await redis.get(stopKey(streamId)).catch(() => null)
    if (flagged && active) {
      controller.abort(new DOMException("Kullanıcı durdurdu", "AbortError"))
      return
    }
    if (active) timer = setTimeout(tick, STOP_POLL_MS)
  }
  let timer: ReturnType<typeof setTimeout> = setTimeout(tick, STOP_POLL_MS)
  return () => {
    active = false
    clearTimeout(timer)
  }
}
