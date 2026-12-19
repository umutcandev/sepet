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
import { idListSchema, receiptListQuery, saveFromConversationSchema } from "@/lib/api/v1/schemas"
import { revalidateReceipts } from "@/lib/api/v1/revalidate"
import { deleteReceipts, listReceiptsPaginated, searchReceipts } from "@/lib/services/receipts"
import { saveReceiptFromConversation } from "@/lib/services/conversation-records"

export const runtime = "nodejs"

export const GET = withActor(async (req, actor) => {
  const q = readQuery(req, receiptListQuery)
  if (!q.ok) return q.res
  const { offset, sort, q: text } = q.data
  if (text) return ok(searchPage(await searchReceipts(actor.ctx, text, sort, searchRange(offset)), offset))
  const res = await listReceiptsPaginated(actor.ctx, { offset, sort })
  return ok(page(res.items, res.hasMore, offset))
})

export const POST = withActor(async (req, actor) => {
  const body = await readBody(req, saveFromConversationSchema)
  if (!body.ok) return body.res
  const res = await saveReceiptFromConversation(actor.ctx, { ...body.data, name: body.data.name ?? null })
  if (!res) return notFound()
  if (!res.ok) return fail("storage_limit_reached", 409)
  revalidateReceipts()
  return ok({ id: res.id }, 201)
})

export const DELETE = withActor(async (req, actor) => {
  const body = await readBody(req, idListSchema)
  if (!body.ok) return body.res
  const res = await deleteReceipts(actor.ctx, body.data.ids)
  if (res.deleted > 0) revalidateReceipts()
  return ok(res)
})
