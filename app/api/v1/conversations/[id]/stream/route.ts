import { UI_MESSAGE_STREAM_HEADERS } from "ai"

import { fail, noContent, notFound, withActor } from "@/lib/api/v1/http"
import { resumeStream } from "@/lib/assistant/resumable"
import { getConversationMeta } from "@/lib/services/conversations"

export const runtime = "nodejs"
export const maxDuration = 120

// Akış baştan gönderilir; ölü turdan kalan activeStreamId getConversationMeta'da null gelir.
export const GET = withActor<{ id: string }>(async (_req, actor, { id }) => {
  const meta = await getConversationMeta(actor.ctx, id)
  if (!meta) return notFound()
  const streamId = meta.activeStreamId
  if (!streamId) return noContent()
  const res = await resumeStream(streamId)
  if (res.kind === "done") return noContent()
  if (res.kind === "pending") return fail("stream_pending", 503, undefined, { "Retry-After": "2" })
  return new Response(res.stream.pipeThrough(new TextEncoderStream()), {
    headers: { ...UI_MESSAGE_STREAM_HEADERS, "x-stream-id": streamId },
  })
})
