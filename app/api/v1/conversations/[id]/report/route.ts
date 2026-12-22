import { fail, noContent, readBody, withActor } from "@/lib/api/v1/http"
import { reportCreateSchema } from "@/lib/api/v1/schemas"
import { reportMessage } from "@/lib/services/reports"

export const runtime = "nodejs"

const STATUS = { invalid: 400, not_found: 404, rate_limited: 429, failed: 500 } as const

export const POST = withActor<{ id: string }>(async (req, actor, { id }) => {
  const body = await readBody(req, reportCreateSchema)
  if (!body.ok) return body.res
  const source = actor.via === "bearer" ? "android" : "web"
  const res = await reportMessage(actor.ctx, source, { conversationId: id, ...body.data })
  if (res.ok) return noContent()
  return fail(
    res.error,
    STATUS[res.error],
    undefined,
    res.error === "rate_limited" ? { "Retry-After": String(res.retryAfter) } : {},
  )
})
