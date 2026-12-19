import {
  fail,
  notFound,
  ok,
  page,
  readBody,
  readQuery,
  searchPage,
  searchRange,
  withActor,
} from "@/lib/api/v1/http"
import { basketListQuery, idListSchema, saveFromConversationSchema } from "@/lib/api/v1/schemas"
import { revalidateBaskets } from "@/lib/api/v1/revalidate"
import { deleteBaskets, listBasketsPaginated, searchBaskets } from "@/lib/services/baskets"
import { saveBasketFromConversation } from "@/lib/services/conversation-records"

export const runtime = "nodejs"

export const GET = withActor(async (req, actor) => {
  const q = readQuery(req, basketListQuery)
  if (!q.ok) return q.res
  const { offset, sort, q: text } = q.data
  if (text) return ok(searchPage(await searchBaskets(actor.ctx, text, sort, searchRange(offset)), offset))
  const res = await listBasketsPaginated(actor.ctx, { offset, sort })
  return ok(page(res.items, res.hasMore, offset))
})

// Aynı karttan (toolCallId) ikinci kayıt açılmaz.
export const POST = withActor(async (req, actor) => {
  const body = await readBody(req, saveFromConversationSchema)
  if (!body.ok) return body.res
  const res = await saveBasketFromConversation(actor.ctx, { ...body.data, name: body.data.name ?? null })
  if (!res) return notFound()
  if (!res.ok) return fail("storage_limit_reached", 409)
  revalidateBaskets()
  return ok({ id: res.id }, 201)
})

export const DELETE = withActor(async (req, actor) => {
  const body = await readBody(req, idListSchema)
  if (!body.ok) return body.res
  const res = await deleteBaskets(actor.ctx, body.data.ids)
  if (res.deleted > 0) revalidateBaskets()
  return ok(res)
})
