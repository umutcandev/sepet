import "server-only"
import { createHmac, timingSafeEqual } from "node:crypto"

import { redis } from "@/lib/redis"

// Opak, imzalı kimlikler: fiyatlama_id / karsilastirma_id ve onay_kodu.
const rawSecret = process.env.AUTH_SECRET
if (!rawSecret) throw new Error("AUTH_SECRET is not set")
const secret: string = rawSecret

function sign(payload: string): string {
  return createHmac("sha256", `mcp:${secret}`).update(payload).digest("base64url").slice(0, 22)
}

function verify(payload: string, sig: string): boolean {
  const expected = Buffer.from(sign(payload))
  const got = Buffer.from(sig)
  return expected.length === got.length && timingSafeEqual(expected, got)
}

type RecordKind = "f" | "k"

/** Sohbet + tool çağrısına işaret eden kimlik (f: fiyatlama, k: karşılaştırma). */
export function encodeRecordId(
  kind: RecordKind,
  conversationId: string,
  toolCallId: string,
): string {
  const payload = `${kind}.${conversationId}.${toolCallId}`
  return `${Buffer.from(payload).toString("base64url")}.${sign(payload)}`
}

export function decodeRecordId(
  kind: RecordKind,
  id: string,
): { conversationId: string; toolCallId: string } | null {
  if (typeof id !== "string" || id.length > 256) return null
  const [body, sig] = id.split(".")
  if (!body || !sig) return null
  const payload = Buffer.from(body, "base64url").toString("utf8")
  if (!verify(payload, sig)) return null
  const [k, conversationId, toolCallId] = payload.split(".")
  if (k !== kind || !conversationId || !toolCallId) return null
  return { conversationId, toolCallId }
}

const CONFIRM_TTL_S = 5 * 60

/** Yıkıcı işlem onayı: kullanıcı + araç + sıralı kimlik kümesine bağlı, 5 dk, tek kullanımlık. */
export function issueConfirmCode(userId: string, tool: string, ids: string[]): string {
  const exp = Math.floor(Date.now() / 1000) + CONFIRM_TTL_S
  const payload = `${userId}|${tool}|${[...ids].sort().join(",")}|${exp}`
  return `${exp}.${sign(payload)}`
}

export async function consumeConfirmCode(
  userId: string,
  tool: string,
  ids: string[],
  code: string,
): Promise<boolean> {
  const [expRaw, sig] = (code ?? "").split(".")
  const exp = Number(expRaw)
  if (!sig || !Number.isFinite(exp) || exp * 1000 < Date.now()) return false
  const payload = `${userId}|${tool}|${[...ids].sort().join(",")}|${exp}`
  if (!verify(payload, sig)) return false
  const fresh = await redis.set(`mcp:confirm:${sig}`, 1, { ex: CONFIRM_TTL_S, nx: true })
  return fresh === "OK"
}
