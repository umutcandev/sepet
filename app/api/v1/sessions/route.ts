import { fail, noContent, ok, withActor } from "@/lib/api/v1/http"
import { listSessions, revokeAllSessions } from "@/lib/services/sessions"

export const runtime = "nodejs"

export const GET = withActor(async (_req, actor) => {
  const rows = await listSessions(actor.ctx)
  return ok({
    items: rows.map((r) => ({ ...r, current: r.id === actor.sessionId })),
    currentSessionId: actor.sessionId ?? null,
  })
})

export const DELETE = withActor(async (_req, actor) => {
  if (!actor.sessionId) return fail("no_current_session", 409)
  await revokeAllSessions(actor.ctx, { exceptId: actor.sessionId })
  return noContent()
})
