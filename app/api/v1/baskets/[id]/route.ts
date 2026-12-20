import { notFound, ok, withActor } from "@/lib/api/v1/http"
import { getBasket } from "@/lib/services/baskets"

export const runtime = "nodejs"

export const GET = withActor<{ id: string }>(async (_req, actor, { id }) => {
  const basket = await getBasket(actor.ctx, id)
  return basket ? ok(basket) : notFound()
})
