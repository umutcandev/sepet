"use server"

import { revalidatePath } from "next/cache"
import { auth } from "@/auth"
import { isUuid } from "@/lib/utils"
import { type ReceiptSort, DEFAULT_RECEIPT_SORT } from "@/lib/receipt-sort"
import { webCtx } from "@/lib/services/context"
import * as svc from "@/lib/services/receipts"
import { saveReceiptFromConversation } from "@/lib/services/conversation-records"

export type ReceiptListItem = svc.ReceiptListItem
export type SaveReceiptResult = svc.SaveReceiptResult

export async function saveReceipt(
  input: Omit<svc.SaveReceiptInput, "image"> & {
    imageUrl: string
    imageR2Key: string
  },
): Promise<svc.SaveReceiptResult> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  const { imageUrl, imageR2Key, ...rest } = input
  // Web fişi her zaman Sepet'in okuduğu görsele bağlıdır.
  if (typeof imageUrl !== "string" || typeof imageR2Key !== "string") {
    throw new Error("invalid_image_key")
  }
  const res = await svc.saveReceipt(webCtx(session.user.id), {
    ...rest,
    image: { url: imageUrl, r2Key: imageR2Key },
  })
  if (res.ok) revalidatePath("/fis-gecmisi")
  return res
}

export async function deleteReceipt(id: string): Promise<void> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  if (!isUuid(id)) throw new Error("not_found")
  const { deleted } = await svc.deleteReceipts(webCtx(session.user.id), [id])
  if (deleted === 0) throw new Error("not_found")
  revalidatePath("/fis-gecmisi")
}

export async function deleteReceipts(
  ids: string[],
): Promise<{ deleted: number }> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  const { deleted } = await svc.deleteReceipts(webCtx(session.user.id), ids)
  if (deleted > 0) revalidatePath("/fis-gecmisi")
  return { deleted }
}

export async function listReceiptsPaginated(
  offset = 0,
  sort: ReceiptSort = DEFAULT_RECEIPT_SORT,
): Promise<{ items: svc.ReceiptListItem[]; hasMore: boolean }> {
  const session = await auth()
  if (!session?.user?.id) return { items: [], hasMore: false }
  return svc.listReceiptsPaginated(webCtx(session.user.id), { offset, sort })
}

export async function searchReceipts(
  query: string,
  sort: ReceiptSort = DEFAULT_RECEIPT_SORT,
): Promise<svc.ReceiptListItem[]> {
  const session = await auth()
  if (!session?.user?.id) return []
  return svc.searchReceipts(webCtx(session.user.id), query, sort)
}

/** Görselsiz (MCP'den gelen) fiş: veriler sohbet kaydından okunur. */
export async function saveConversationReceipt(input: {
  conversationId: string
  toolCallId: string
  name?: string | null
}): Promise<svc.SaveReceiptResult> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  if (!isUuid(input.conversationId) || typeof input.toolCallId !== "string") {
    throw new Error("not_found")
  }
  const res = await saveReceiptFromConversation(webCtx(session.user.id), {
    conversationId: input.conversationId,
    toolCallId: input.toolCallId.slice(0, 64),
    name: input.name ?? null,
  })
  if (!res) throw new Error("not_found")
  if (res.ok) revalidatePath("/fis-gecmisi")
  return res
}
