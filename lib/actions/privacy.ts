"use server"

import { revalidatePath } from "next/cache"

import { auth } from "@/auth"
import { webCtx } from "@/lib/services/context"
import * as svc from "@/lib/services/privacy"

export async function clearAllBaskets(): Promise<{ deleted: number }> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  const res = await svc.clearAllBaskets(webCtx(session.user.id))
  if (res.deleted > 0) revalidatePath("/sepetlerim")
  return res
}

export async function clearAllReceipts(): Promise<{ deleted: number }> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  const res = await svc.clearAllReceipts(webCtx(session.user.id))
  if (res.deleted > 0) revalidatePath("/fis-gecmisi")
  return res
}

export async function clearAllConversations(): Promise<{ deleted: number }> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  const res = await svc.clearAllConversations(webCtx(session.user.id))
  if (res.deleted > 0) {
    revalidatePath("/asistan", "layout")
    revalidatePath("/sohbetler")
  }
  return res
}
