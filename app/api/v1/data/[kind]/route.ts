import { notFound, ok, withActor } from "@/lib/api/v1/http"
import { dataKindSchema } from "@/lib/api/v1/schemas"
import {
  revalidateBaskets,
  revalidateConversations,
  revalidateReceipts,
} from "@/lib/api/v1/revalidate"
import {
  clearAllBaskets,
  clearAllConversations,
  clearAllReceipts,
} from "@/lib/services/privacy"

export const runtime = "nodejs"

export const DELETE = withActor<{ kind: string }>(async (_req, actor, params) => {
  const kind = dataKindSchema.safeParse(params.kind)
  if (!kind.success) return notFound()
  if (kind.data === "conversations") {
    const res = await clearAllConversations(actor.ctx)
    if (res.deleted > 0) revalidateConversations()
    return ok(res)
  }
  if (kind.data === "baskets") {
    const res = await clearAllBaskets(actor.ctx)
    if (res.deleted > 0) revalidateBaskets()
    return ok(res)
  }
  const res = await clearAllReceipts(actor.ctx)
  if (res.deleted > 0) revalidateReceipts()
  return ok(res)
})
