"use server"

import { revalidatePath } from "next/cache"
import { auth } from "@/auth"
import { isUuid } from "@/lib/utils"
import { type BasketSort, DEFAULT_BASKET_SORT } from "@/lib/basket-sort"
import { webCtx } from "@/lib/services/context"
import * as svc from "@/lib/services/baskets"

export type BasketListItem = svc.BasketListItem
export type SaveBasketResult = svc.SaveBasketResult

export async function saveBasket(
  input: svc.SaveBasketInput,
): Promise<svc.SaveBasketResult> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  const res = await svc.saveBasket(webCtx(session.user.id), input)
  if (res.ok) revalidatePath("/sepetlerim")
  return res
}

export async function deleteBasket(id: string): Promise<void> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  if (!isUuid(id)) throw new Error("not_found")
  await svc.deleteBaskets(webCtx(session.user.id), [id])
  revalidatePath("/sepetlerim")
}

export async function deleteBaskets(
  ids: string[],
): Promise<{ deleted: number }> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  const { deleted } = await svc.deleteBaskets(webCtx(session.user.id), ids)
  if (deleted > 0) revalidatePath("/sepetlerim")
  return { deleted }
}

export async function listBasketsPaginated(
  offset = 0,
  sort: BasketSort = DEFAULT_BASKET_SORT,
): Promise<{ items: svc.BasketListItem[]; hasMore: boolean }> {
  const session = await auth()
  if (!session?.user?.id) return { items: [], hasMore: false }
  return svc.listBasketsPaginated(webCtx(session.user.id), { offset, sort })
}

export async function searchBaskets(
  query: string,
  sort: BasketSort = DEFAULT_BASKET_SORT,
): Promise<svc.BasketListItem[]> {
  const session = await auth()
  if (!session?.user?.id) return []
  return svc.searchBaskets(webCtx(session.user.id), query, sort)
}
