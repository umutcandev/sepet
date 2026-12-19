import { fail, noContent, ok, readBody, withActor } from "@/lib/api/v1/http"
import { avatarSetSchema } from "@/lib/api/v1/schemas"
import { resetAvatar, setAvatar } from "@/lib/services/profile"

export const runtime = "nodejs"

// publicUrl: POST /api/v1/uploads/avatar/:id/complete yanıtındaki adres.
export const POST = withActor(async (req, actor) => {
  const body = await readBody(req, avatarSetSchema)
  if (!body.ok) return body.res
  const res = await setAvatar(actor.ctx, body.data.publicUrl)
  if (!res.ok) return fail("invalid_image", 400, res.error)
  return ok({ avatar: body.data.publicUrl })
})

export const DELETE = withActor(async (_req, actor) => {
  await resetAvatar(actor.ctx)
  return noContent()
})
