import { fail, notFound, ok, readBody, withActor } from "@/lib/api/v1/http"
import { uploadSignSchema } from "@/lib/api/v1/schemas"
import { signUpload } from "@/lib/storage/direct-upload"
import { uploadKind } from "@/lib/api/v1/uploads"

export const runtime = "nodejs"

// 1. adım: uygulama görseli EXIF'siz yeniden kodlayıp imzalı adrese doğrudan PUT eder.
export const POST = withActor<{ kind: string }>(async (req, actor, params) => {
  const kind = uploadKind(params.kind)
  if (!kind) return notFound()
  const body = await readBody(req, uploadSignSchema)
  if (!body.ok) return body.res
  const res = await signUpload({ userId: actor.userId, kind, ...body.data })
  if (!res.ok) return fail("invalid_upload", res.status, res.message)
  const { ok: _ok, ...data } = res
  return ok(data, 201)
})
