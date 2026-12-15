"use server"

import { revalidatePath } from "next/cache"
import { auth } from "@/auth"
import { getUserLocationContext } from "@/lib/auth/location"
import { productLimiter } from "@/lib/security/rate-limit"
import { checkLimit } from "@/lib/security/action-rate-limit"
import { webCtx } from "@/lib/services/context"
import {
  selectionInputSchema,
  updateBasketItemSelection as updateSelection,
  type SelectionInput,
  type UpdateSelectionResult as SvcResult,
} from "@/lib/services/basket-selection"

export type UpdateSelectionResult = SvcResult

/** Sepet Özeti'nde bir kalemin ürünlerini kullanıcının seçimiyle değiştirir. */
export async function updateBasketItemSelection(
  raw: SelectionInput,
): Promise<UpdateSelectionResult> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  const userId = session.user.id

  if (!selectionInputSchema.safeParse(raw).success) {
    return { ok: false, error: "invalid" }
  }
  const limit = await checkLimit(productLimiter, `selection:user:${userId}`)
  if (!limit.ok) return { ok: false, error: "rate_limited" }

  const loc = await getUserLocationContext().catch(() => null)
  if (!loc) return { ok: false, error: "failed" }
  const res = await updateSelection(webCtx(userId), loc, raw)
  if (res.ok && res.savedBasketId) {
    revalidatePath("/sepetlerim")
    revalidatePath(`/sepetlerim/${res.savedBasketId}`)
  }
  return res
}
