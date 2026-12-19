import {
  ok,
  page,
  readBody,
  readQuery,
  searchPage,
  searchRange,
  withActor,
} from "@/lib/api/v1/http"
import { conversationListQuery, idListSchema } from "@/lib/api/v1/schemas"
import { revalidateConversations } from "@/lib/api/v1/revalidate"
import {
  deleteConversations,
  listConversationsPaginated,
  searchConversations,
  type ConversationFilter,
} from "@/lib/services/conversations"

export const runtime = "nodejs"

export const GET = withActor(async (req, actor) => {
  const q = readQuery(req, conversationListQuery)
  if (!q.ok) return q.res
  const { offset, sort, starred, q: text } = q.data
  const filter: ConversationFilter =
    starred === undefined ? {} : { starred: starred === "true" }
  if (text) {
    const rows = await searchConversations(actor.ctx, text, sort, filter, searchRange(offset))
    return ok(searchPage(rows, offset))
  }
  const res = await listConversationsPaginated(actor.ctx, { offset, sort, filter })
  return ok(page(res.items, res.hasMore, offset))
})

export const DELETE = withActor(async (req, actor) => {
  const body = await readBody(req, idListSchema)
  if (!body.ok) return body.res
  const res = await deleteConversations(actor.ctx, body.data.ids)
  if (res.deleted > 0) revalidateConversations()
  return ok(res)
})
