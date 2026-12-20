import { notFound, ok, withActor } from "@/lib/api/v1/http"
import { getReceipt } from "@/lib/services/receipts"

export const runtime = "nodejs"

export const GET = withActor<{ id: string }>(async (_req, actor, { id }) => {
  const receipt = await getReceipt(actor.ctx, id)
  return receipt ? ok(receipt) : notFound()
})
