"use server"

import { revalidatePath } from "next/cache"
import type { UIMessage } from "ai"
import { auth } from "@/auth"
import {
  type ConversationSort,
  DEFAULT_CONVERSATION_SORT,
} from "@/lib/conversation-sort"
import { isUuid } from "@/lib/utils"
import { webCtx } from "@/lib/services/context"
import * as svc from "@/lib/services/conversations"

function revalidateLists() {
  revalidatePath("/asistan", "layout")
  revalidatePath("/sohbetler")
}

export async function createConversation(input: {
  firstUserMessage: UIMessage
}): Promise<{ id: string; title: string }> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  const row = await svc.createConversation(webCtx(session.user.id), {
    title: svc.titleFromMessage(input.firstUserMessage),
  })
  revalidatePath("/asistan", "layout")
  return row
}

export async function listConversations() {
  const session = await auth()
  if (!session?.user?.id) return []
  return svc.listConversations(webCtx(session.user.id))
}

export async function listConversationsPaginated(
  offset = 0,
  sort: ConversationSort = DEFAULT_CONVERSATION_SORT,
) {
  const session = await auth()
  if (!session?.user?.id) return { items: [], hasMore: false }
  return svc.listConversationsPaginated(webCtx(session.user.id), { offset, sort })
}

export async function searchConversations(
  query: string,
  sort: ConversationSort = DEFAULT_CONVERSATION_SORT,
) {
  const session = await auth()
  if (!session?.user?.id) return []
  return svc.searchConversations(webCtx(session.user.id), query, sort)
}

export async function getConversation(id: string) {
  const session = await auth()
  if (!session?.user?.id) return null
  return svc.getConversation(webCtx(session.user.id), id)
}

export async function deleteConversation(id: string): Promise<void> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  if (!isUuid(id)) throw new Error("not_found")
  await svc.deleteConversations(webCtx(session.user.id), [id])
  revalidateLists()
}

export async function deleteConversations(
  ids: string[],
): Promise<{ deleted: number }> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  const { deleted } = await svc.deleteConversations(webCtx(session.user.id), ids)
  if (deleted > 0) revalidateLists()
  return { deleted }
}

export async function setConversationStarred(
  id: string,
  starred: boolean,
): Promise<void> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  if (!isUuid(id)) throw new Error("not_found")
  await svc.setConversationStarred(webCtx(session.user.id), id, starred)
  revalidateLists()
}

export async function renameConversation(
  id: string,
  title: string,
): Promise<void> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  await svc.renameConversation(webCtx(session.user.id), id, title)
  revalidatePath("/asistan", "layout")
}
