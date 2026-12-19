import { fail, ok, readBody, withActor } from "@/lib/api/v1/http"
import { selectionSchema } from "@/lib/api/v1/schemas"
import { revalidateBaskets } from "@/lib/api/v1/revalidate"
import { getUserLocationContext } from "@/lib/auth/location"
import { productLimiter } from "@/lib/security/rate-limit"
import { updateBasketItemSelection } from "@/lib/services/basket-selection"

export const runtime = "nodejs"

const STATUS = { invalid: 400, not_found: 404, no_products: 422, rate_limited: 429, failed: 500 } as const

// Kart kaydedildiyse kayıtlı sepet de güncellenir.
export const PATCH = withActor<{ id: string }>(async (req, actor, { id }) => {
  const body = await readBody(req, selectionSchema)
  if (!body.ok) return body.res
  const { success } = await productLimiter.limit(`selection:user:${actor.userId}`)
  if (!success) return fail("rate_limited", 429)
  const loc = await getUserLocationContext(actor.userId)
  const res = await updateBasketItemSelection(actor.ctx, loc, { conversationId: id, ...body.data })
  if (!res.ok) return fail(res.error, STATUS[res.error])
  if (res.savedBasketId) revalidateBaskets(res.savedBasketId)
  return ok(res)
})
