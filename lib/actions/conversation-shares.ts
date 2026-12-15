"use server"

import { auth } from "@/auth"
import { webCtx } from "@/lib/services/context"
import * as svc from "@/lib/services/shares"
import type { ShareInfo, ShareResult as Result, ShareStatus } from "@/lib/share/types"

export async function getConversationShareStatus(
  conversationId: string,
): Promise<Result<{ status: ShareStatus }>> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "unauthorized" }
  return svc.getConversationShareStatus(webCtx(session.user.id), conversationId)
}

export async function shareConversation(input: {
  conversationId: string
  anonymous: boolean
  hideImages?: boolean
}): Promise<Result<{ share: ShareInfo; created: boolean }>> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "unauthorized" }
  return svc.shareConversation(webCtx(session.user.id), input)
}

export async function setConversationShareAnonymous(input: {
  conversationId: string
  anonymous: boolean
}): Promise<Result<{ anonymous: boolean }>> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "unauthorized" }
  return svc.setConversationShareFlags(webCtx(session.user.id), {
    conversationId: input.conversationId,
    anonymous: input.anonymous,
  })
}

export async function setConversationShareHideImages(input: {
  conversationId: string
  hideImages: boolean
}): Promise<Result<{ hideImages: boolean }>> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "unauthorized" }
  return svc.setConversationShareFlags(webCtx(session.user.id), {
    conversationId: input.conversationId,
    hideImages: input.hideImages,
  })
}

export async function unshareConversation(
  conversationId: string,
): Promise<Result<object>> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "unauthorized" }
  return svc.unshareConversation(webCtx(session.user.id), conversationId)
}
