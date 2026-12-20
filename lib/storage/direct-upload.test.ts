import { test } from "node:test"
import assert from "node:assert/strict"

process.env.UPSTASH_REDIS_REST_URL ??= "https://example.upstash.io"
process.env.UPSTASH_REDIS_REST_TOKEN ??= "test"

const sharp = async () => (await import("sharp")).default
const image = async (enc: "jpeg" | "png" | "webp", exif = false) => {
  const s = (await sharp())({ create: { width: 32, height: 24, channels: 3, background: "#3a3" } })
  const out = enc === "jpeg" ? s.jpeg() : enc === "png" ? s.png() : s.webp()
  return new Uint8Array(await (exif ? out.withExif({ IFD0: { Make: "Sepet" } }) : out).toBuffer())
}

test("completeUpload: başkasının ya da başka türün uploadId'si sahiplenilemez", async () => {
  const { ownsUpload } = await import("./direct-upload")
  assert.ok(ownsUpload({ userId: "u1", kind: "receipt" }, { userId: "u1", kind: "receipt" }))
  assert.ok(!ownsUpload({ userId: "u1", kind: "receipt" }, { userId: "u2", kind: "receipt" }))
  assert.ok(!ownsUpload({ userId: "u1", kind: "receipt" }, { userId: "u1", kind: "avatar" }))
})

test("completeUpload: boyut imzadakiyle aynı ve 8 MB içinde olmalı", async () => {
  const { sizeAccepted } = await import("./direct-upload")
  assert.ok(sizeAccepted({ contentType: "image/jpeg", size: 1000 }, 1000))
  assert.ok(!sizeAccepted({ contentType: "image/jpeg", size: 1000 }, 1001))
  assert.ok(!sizeAccepted({ contentType: "image/jpeg", size: 9 * 1024 * 1024 }, 9 * 1024 * 1024))
  assert.ok(!sizeAccepted({ contentType: "image/jpeg", size: 1000 }, undefined))
})

test("completeUpload: yanlış tür, EXIF'li dosya ve temiz dosya", async () => {
  const { inspectBytes } = await import("./direct-upload")
  assert.equal(inspectBytes("image/png", await image("jpeg")), "invalid_type")
  assert.equal(inspectBytes("image/jpeg", new TextEncoder().encode("<html>not an image</html>")), "invalid_type")
  for (const enc of ["jpeg", "png", "webp"] as const) {
    const type = `image/${enc}` as const
    assert.equal(inspectBytes(type, await image(enc)), null, `${enc} temiz`)
    assert.equal(inspectBytes(type, await image(enc, true)), "has_metadata", `${enc} EXIF'li`)
  }
})

test("completeUpload: kontrol sırasında değişen nesne (412) ayırt edilir", async () => {
  const { isPreconditionFailed } = await import("./direct-upload")
  assert.ok(isPreconditionFailed({ name: "PreconditionFailed" }))
  assert.ok(isPreconditionFailed({ $metadata: { httpStatusCode: 412 } }))
  assert.ok(!isPreconditionFailed({ $metadata: { httpStatusCode: 404 } }))
  assert.ok(!isPreconditionFailed(null))
})
