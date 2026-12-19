import "server-only"
import {
  CopyObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"

import { redis } from "@/lib/redis"
import {
  getR2Bucket,
  getR2Client,
  getR2PresignClient,
  publicUrlForKey,
  sniffImageType,
  validateUpload,
} from "./r2"
import { embeddedMetadata } from "./image-metadata"

// Doğrudan PUT: Vercel'in 4,5 MB gövde sınırı yok. incoming/ için R2'de 1 günlük lifecycle kuralı ve
// herkese açık alan adında WAF engeli var (bkz. docs/android/api/README.md → Sunucu kurulumu).

export type UploadKind = "receipt" | "avatar"
type ImageType = "image/jpeg" | "image/png" | "image/webp"

const SIGN_TTL_S = 5 * 60
const RECORD_TTL_S = 15 * 60
// Tamamlanmamış yükleme sınırı: imzalı adres herkese açık alan adına dosya dağıtmaya dönüşmesin.
const MAX_OPEN_UPLOADS = 5
const EXT: Record<ImageType, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }
const FINAL_PREFIX: Record<UploadKind, string> = { receipt: "receipts", avatar: "avatars" }

type UploadRecord = {
  userId: string
  kind: UploadKind
  key: string
  contentType: ImageType
  size: number
}

const recordKey = (id: string) => `upload:${id}`
const openKey = (userId: string) => `upload:open:${userId}`

export type SignResult =
  | { ok: true; uploadId: string; uploadUrl: string; headers: Record<string, string>; expiresAt: string }
  | { ok: false; status: number; error: string; message?: string }

export async function signUpload(input: {
  userId: string
  kind: UploadKind
  contentType: ImageType
  size: number
}): Promise<SignResult> {
  const check = validateUpload(input)
  if (!check.ok) {
    return { ok: false, status: check.status, error: "invalid_upload", message: check.reason }
  }

  const now = Date.now()
  await redis.zremrangebyscore(openKey(input.userId), 0, now - RECORD_TTL_S * 1000)
  if ((await redis.zcard(openKey(input.userId))) >= MAX_OPEN_UPLOADS) {
    return { ok: false, status: 429, error: "too_many_open_uploads" }
  }

  const uploadId = crypto.randomUUID()
  const key = `incoming/${input.userId}/${uploadId}.${EXT[input.contentType]}`
  // R2 imzadakinden farklı Content-Type/Length ile gelen yüklemeyi 403 ile reddeder.
  const uploadUrl = await getSignedUrl(
    getR2PresignClient(),
    new PutObjectCommand({
      Bucket: getR2Bucket(),
      Key: key,
      ContentType: input.contentType,
      ContentLength: input.size,
    }),
    { expiresIn: SIGN_TTL_S, signableHeaders: new Set(["content-type", "content-length"]) },
  )
  const record: UploadRecord = { ...input, key }
  await redis.set(recordKey(uploadId), record, { ex: RECORD_TTL_S })
  await redis.zadd(openKey(input.userId), { score: now, member: uploadId })
  await redis.expire(openKey(input.userId), RECORD_TTL_S)
  return {
    ok: true,
    uploadId,
    uploadUrl,
    headers: { "Content-Type": input.contentType, "Content-Length": String(input.size) },
    expiresAt: new Date(Date.now() + SIGN_TTL_S * 1000).toISOString(),
  }
}

export type CompleteError =
  | "not_found"
  | "not_uploaded"
  | "size_mismatch"
  | "invalid_type"
  | "has_metadata"
  | "unreadable_image"
  | "changed"

export type CompleteResult =
  | { ok: true; key: string; publicUrl: string }
  | { ok: false; error: CompleteError }

export function isPreconditionFailed(err: unknown): boolean {
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } } | null
  return e?.$metadata?.httpStatusCode === 412 || e?.name === "PreconditionFailed"
}

/** Başkasının ya da başka türün uploadId'si sahiplenilemez. */
export function ownsUpload(
  rec: Pick<UploadRecord, "userId" | "kind">,
  input: { userId: string; kind: UploadKind },
): boolean {
  return rec.userId === input.userId && rec.kind === input.kind
}

/** HEAD'deki gerçek boyut imzadakiyle aynı ve sınır içinde olmalı. */
export function sizeAccepted(rec: Pick<UploadRecord, "contentType" | "size">, actual: number | undefined): boolean {
  return actual === rec.size && validateUpload({ contentType: rec.contentType, size: rec.size }).ok
}

/** Baytlar imzalanan türde ve metadata'sız mı; değilse hata kodu. */
export function inspectBytes(contentType: ImageType, bytes: Uint8Array): CompleteError | null {
  if (sniffImageType(bytes) !== contentType) return "invalid_type"
  const meta = embeddedMetadata(bytes, contentType)
  if (meta === "metadata") return "has_metadata"
  if (meta === "unknown") return "unreadable_image"
  return null
}

async function readObject(key: string, etag: string | undefined): Promise<Uint8Array> {
  const res = await getR2Client().send(
    new GetObjectCommand({ Bucket: getR2Bucket(), Key: key, IfMatch: etag }),
  )
  if (!res.Body) return new Uint8Array()
  return (res.Body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray()
}

async function deleteKey(key: string): Promise<void> {
  await getR2Client()
    .send(new DeleteObjectCommand({ Bucket: getR2Bucket(), Key: key }))
    .catch(() => {})
}

/** Başkasının uploadId'si "not_found" döner (varlık sızmasın). */
export async function completeUpload(input: {
  userId: string
  kind: UploadKind
  uploadId: string
}): Promise<CompleteResult> {
  if (!/^[0-9a-f-]{36}$/i.test(input.uploadId)) return { ok: false, error: "not_found" }
  // GETDEL: eşzamanlı iki tamamlama aynı nesneyi iki kez kopyalamaz.
  const rec = await redis.getdel<UploadRecord>(recordKey(input.uploadId))
  if (!rec) return { ok: false, error: "not_found" }
  if (!ownsUpload(rec, input)) {
    await redis.set(recordKey(input.uploadId), rec, { ex: RECORD_TTL_S }).catch(() => {})
    return { ok: false, error: "not_found" }
  }

  const closeOpen = () => redis.zrem(openKey(rec.userId), input.uploadId).catch(() => 0)
  const reject = async (error: CompleteError): Promise<CompleteResult> => {
    await deleteKey(rec.key)
    await closeOpen()
    return { ok: false, error }
  }

  let head
  try {
    head = await getR2Client().send(new HeadObjectCommand({ Bucket: getR2Bucket(), Key: rec.key }))
  } catch {
    // Yükleme henüz bitmemiş: kayıt geri konur, istemci yeniden deneyebilir.
    await redis.set(recordKey(input.uploadId), rec, { ex: RECORD_TTL_S }).catch(() => {})
    return { ok: false, error: "not_uploaded" }
  }
  if (!sizeAccepted(rec, head.ContentLength)) return reject("size_mismatch")

  // İmzalı URL 5 dk geçerli: kontrol ile kopya arasında nesne değiştirilemesin diye ETag sabitlenir.
  const etag = head.ETag
  const bucket = getR2Bucket()
  const key = `${FINAL_PREFIX[rec.kind]}/${rec.userId}/${crypto.randomUUID()}.${EXT[rec.contentType]}`
  try {
    // Metadata görüntü verisinden sonra da gelebilir: tamamı okunur (en fazla 8 MB, R2 → fonksiyon).
    const problem = inspectBytes(rec.contentType, await readObject(rec.key, etag))
    if (problem) return reject(problem)
    await getR2Client().send(
      new CopyObjectCommand({
        Bucket: bucket,
        Key: key,
        CopySource: `${bucket}/${rec.key}`,
        CopySourceIfMatch: etag,
        ContentType: rec.contentType,
        MetadataDirective: "REPLACE",
      }),
    )
  } catch (err) {
    if (isPreconditionFailed(err)) return reject("changed")
    await redis.set(recordKey(input.uploadId), rec, { ex: RECORD_TTL_S }).catch(() => {})
    throw err
  }
  await deleteKey(rec.key)
  await closeOpen()
  return { ok: true, key, publicUrl: publicUrlForKey(key) }
}
