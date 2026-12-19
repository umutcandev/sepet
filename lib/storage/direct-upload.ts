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

// Doğrudan PUT: Vercel'in 4,5 MB gövde sınırı yok. incoming/ önekine R2'de 1 günlük lifecycle kuralı var.

export type UploadKind = "receipt" | "avatar"
type ImageType = "image/jpeg" | "image/png" | "image/webp"

const SIGN_TTL_S = 5 * 60
const RECORD_TTL_S = 15 * 60
const HEAD_BYTES = 64 * 1024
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

export type SignResult =
  | { ok: true; uploadId: string; uploadUrl: string; headers: Record<string, string>; expiresAt: string }
  | { ok: false; status: number; message: string }

export async function signUpload(input: {
  userId: string
  kind: UploadKind
  contentType: ImageType
  size: number
}): Promise<SignResult> {
  const check = validateUpload(input)
  if (!check.ok) return { ok: false, status: check.status, message: check.reason }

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

export type CompleteResult =
  | { ok: true; key: string; publicUrl: string }
  | { ok: false; error: CompleteError }

function isPreconditionFailed(err: unknown): boolean {
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } } | null
  return e?.$metadata?.httpStatusCode === 412 || e?.name === "PreconditionFailed"
}

async function readRange(key: string, range: string, etag: string | undefined): Promise<Uint8Array> {
  const res = await getR2Client().send(
    new GetObjectCommand({ Bucket: getR2Bucket(), Key: key, Range: range, IfMatch: etag }),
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
  if (rec.userId !== input.userId || rec.kind !== input.kind) {
    await redis.set(recordKey(input.uploadId), rec, { ex: RECORD_TTL_S }).catch(() => {})
    return { ok: false, error: "not_found" }
  }

  const reject = async (error: CompleteError): Promise<CompleteResult> => {
    await deleteKey(rec.key)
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
  if (head.ContentLength !== rec.size || !validateUpload({ contentType: rec.contentType, size: rec.size }).ok) {
    return reject("size_mismatch")
  }

  // İmzalı URL 5 dk geçerli: kontrol ile kopya arasında nesne değiştirilemesin diye ETag sabitlenir.
  const etag = head.ETag
  const bucket = getR2Bucket()
  const key = `${FINAL_PREFIX[rec.kind]}/${rec.userId}/${crypto.randomUUID()}.${EXT[rec.contentType]}`
  try {
    const head = await readRange(rec.key, `bytes=0-${HEAD_BYTES - 1}`, etag)
    if (sniffImageType(head) !== rec.contentType) return reject("invalid_type")
    // PNG/WebP'de metadata görüntü verisinden sonra, herhangi bir boyutta gelebilir: tamamı okunur (en fazla 8 MB).
    const bytes =
      rec.contentType !== "image/jpeg" && rec.size > HEAD_BYTES
        ? await readRange(rec.key, `bytes=0-${rec.size - 1}`, etag)
        : head
    const meta = embeddedMetadata(bytes, rec.contentType)
    if (meta === "metadata") return reject("has_metadata")
    if (meta === "unknown") return reject("unreadable_image")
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
    if (isPreconditionFailed(err)) return reject("invalid_type")
    await redis.set(recordKey(input.uploadId), rec, { ex: RECORD_TTL_S }).catch(() => {})
    throw err
  }
  await deleteKey(rec.key)
  return { ok: true, key, publicUrl: publicUrlForKey(key) }
}
