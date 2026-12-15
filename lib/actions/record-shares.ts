"use server"

import { auth } from "@/auth"
import { webCtx } from "@/lib/services/context"
import * as svc from "@/lib/services/shares"
import type { ShareInfo, ShareResult as Result, ShareStatus } from "@/lib/share/types"

export type RecordShareTarget = svc.RecordShareTarget

export async function getRecordShareStatus(
  input: svc.RecordShareTarget,
): Promise<Result<{ status: ShareStatus }>> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "unauthorized" }
  return svc.getRecordShareStatus(webCtx(session.user.id), input)
}

export async function shareRecord(
  input: svc.RecordShareTarget & { anonymous: boolean; hideImages?: boolean },
): Promise<Result<{ share: ShareInfo; created: boolean }>> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "unauthorized" }
  return svc.shareRecord(webCtx(session.user.id), input)
}

export async function setRecordShareAnonymous(
  input: svc.RecordShareTarget & { anonymous: boolean },
): Promise<Result<{ anonymous: boolean }>> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "unauthorized" }
  return svc.setRecordShareFlags(webCtx(session.user.id), {
    kind: input.kind,
    recordId: input.recordId,
    anonymous: input.anonymous,
  })
}

export async function setRecordShareHideImages(
  input: svc.RecordShareTarget & { hideImages: boolean },
): Promise<Result<{ hideImages: boolean }>> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "unauthorized" }
  return svc.setRecordShareFlags(webCtx(session.user.id), {
    kind: input.kind,
    recordId: input.recordId,
    hideImages: input.hideImages,
  })
}

export async function unshareRecord(
  input: svc.RecordShareTarget,
): Promise<Result<object>> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false, error: "unauthorized" }
  return svc.unshareRecord(webCtx(session.user.id), input)
}
