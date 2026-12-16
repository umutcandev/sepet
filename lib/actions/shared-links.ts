"use server"

import { auth } from "@/auth"
import { webCtx } from "@/lib/services/context"
import * as svc from "@/lib/services/shares"
import type { ShareResult as Result } from "@/lib/share/types"

export type SharedLink = svc.SharedLink
export type SharedLinkList = svc.SharedLinkList
export type SharedLinkScope = svc.SharedLinkScope
export type SharedLinkSource = svc.SharedLinkSource

export async function listSharedLinks(): Promise<
  Result<{ list: svc.SharedLinkList }>
> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "unauthorized" }
  return { ok: true, list: await svc.listSharedLinks(webCtx(session.user.id)) }
}

export async function unshareSharedLinks(
  scope: svc.SharedLinkScope,
): Promise<Result<{ deleted: number }>> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "unauthorized" }
  return svc.unshareSharedLinks(webCtx(session.user.id), scope)
}
