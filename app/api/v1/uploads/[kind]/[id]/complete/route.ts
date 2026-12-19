import { fail, notFound, ok, withActor } from "@/lib/api/v1/http"
import { completeUpload } from "@/lib/storage/direct-upload"
import { UPLOAD_ERRORS, uploadKind } from "@/lib/api/v1/uploads"

export const runtime = "nodejs"

// 2. adım; yanıt web'deki yükleme route'uyla aynı.
export const POST = withActor<{ kind: string; id: string }>(async (_req, actor, params) => {
  const kind = uploadKind(params.kind)
  if (!kind) return notFound()
  const res = await completeUpload({ userId: actor.userId, kind, uploadId: params.id })
  if (!res.ok) {
    const e = UPLOAD_ERRORS[res.error]
    return fail(res.error, e.status, e.message)
  }
  return ok({ key: res.key, publicUrl: res.publicUrl })
})
