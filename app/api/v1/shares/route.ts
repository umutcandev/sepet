import { ok, readQuery, withActor } from "@/lib/api/v1/http"
import { sharedLinksDeleteSchema } from "@/lib/api/v1/schemas"
import { shareResponse, shareUrl } from "@/lib/api/v1/share"
import { listSharedLinks, unshareSharedLinks } from "@/lib/services/shares"

export const runtime = "nodejs"

export const GET = withActor(async (_req, actor) => {
  const list = await listSharedLinks(actor.ctx)
  return ok({ ...list, links: list.links.map((l) => ({ ...l, url: shareUrl(l.kind, l.token) })) })
})

export const DELETE = withActor(async (req, actor) => {
  const q = readQuery(req, sharedLinksDeleteSchema)
  if (!q.ok) return q.res
  return shareResponse(actor.userId, await unshareSharedLinks(actor.ctx, q.data.scope))
})
