import { notFound, ok, readBody, withActor } from "@/lib/api/v1/http"
import { conversationPatchSchema } from "@/lib/api/v1/schemas"
import { revalidateConversations } from "@/lib/api/v1/revalidate"
import {
  getConversation,
  getConversationMeta,
  renameConversation,
  setConversationStarred,
} from "@/lib/services/conversations"

export const runtime = "nodejs"

type Params = { id: string }

export const GET = withActor<Params>(async (_req, actor, { id }) => {
  const [conv, meta] = await Promise.all([
    getConversation(actor.ctx, id),
    getConversationMeta(actor.ctx, id),
  ])
  if (!conv || !meta) return notFound()
  return ok({ ...conv, ...meta })
})

export const PATCH = withActor<Params>(async (req, actor, { id }) => {
  const body = await readBody(req, conversationPatchSchema)
  if (!body.ok) return body.res
  const { title, starred } = body.data
  if (title !== undefined && !(await renameConversation(actor.ctx, id, title))) return notFound()
  if (starred !== undefined && !(await setConversationStarred(actor.ctx, id, starred))) {
    return notFound()
  }
  revalidateConversations()
  const meta = await getConversationMeta(actor.ctx, id)
  return meta ? ok(meta) : notFound()
})
