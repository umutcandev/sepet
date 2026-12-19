import { z } from "zod"

import { fail, notFound, ok, readBody, withActor } from "@/lib/api/v1/http"
import { requestStop } from "@/lib/assistant/resumable"
import { getConversationMeta } from "@/lib/services/conversations"

export const runtime = "nodejs"

// streamId gönderilirse eski bir durdurma isteği arada başlamış yeni turu durdurmaz.
const bodySchema = z.object({ streamId: z.string().max(64).optional() })

export const POST = withActor<{ id: string }>(async (req, actor, { id }) => {
  const body = await readBody(req, bodySchema)
  if (!body.ok) return body.res
  const meta = await getConversationMeta(actor.ctx, id)
  if (!meta) return notFound()
  const active = meta.activeStreamId
  if (!active) return ok({ stopped: false })
  if (body.data.streamId && body.data.streamId !== active) return fail("stale_stream", 409)
  await requestStop(active)
  return ok({ stopped: true, streamId: active }, 202)
})
