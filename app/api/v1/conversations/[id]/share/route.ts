import { noContent, readBody, withActor } from "@/lib/api/v1/http"
import { shareCreateSchema, sharePatchSchema } from "@/lib/api/v1/schemas"
import { shareResponse, shareUrl } from "@/lib/api/v1/share"
import {
  getConversationShareStatus,
  setConversationShareFlags,
  shareConversation,
  unshareConversation,
} from "@/lib/services/shares"
import type { ShareInfo, ShareStatus } from "@/lib/share/types"

export const runtime = "nodejs"

type Params = { id: string }

const withUrl = (share: ShareInfo) => ({ ...share, url: shareUrl("conversation", share.token) })

export const GET = withActor<Params>(async (_req, actor, { id }) =>
  shareResponse(actor.userId, await getConversationShareStatus(actor.ctx, id), ({ status }: { status: ShareStatus }) => ({
    authorName: status.authorName,
    share: status.share ? withUrl(status.share) : null,
  })),
)

export const POST = withActor<Params>(async (req, actor, { id }) => {
  const body = await readBody(req, shareCreateSchema)
  if (!body.ok) return body.res
  const res = await shareConversation(actor.ctx, { conversationId: id, ...body.data })
  return shareResponse(actor.userId, res, (v) => ({ share: withUrl(v.share), created: v.created }), res.ok && res.created ? 201 : 200)
})

export const PATCH = withActor<Params>(async (req, actor, { id }) => {
  const body = await readBody(req, sharePatchSchema)
  if (!body.ok) return body.res
  return shareResponse(actor.userId, await setConversationShareFlags(actor.ctx, { conversationId: id, ...body.data }))
})

export const DELETE = withActor<Params>(async (_req, actor, { id }) => {
  const res = await unshareConversation(actor.ctx, id)
  return res.ok ? noContent() : shareResponse(actor.userId, res)
})
