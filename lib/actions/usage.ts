"use server"

import { auth } from "@/auth"
import type { UsageSnapshot } from "@/lib/usage/usage"
import { webCtx } from "@/lib/services/context"
import { getUsageSnapshot as usageFor } from "@/lib/services/profile"

/** Kullanım sekmesi için anlık görüntü; giriş yoksa null. */
export async function getUsageSnapshot(): Promise<UsageSnapshot | null> {
  const session = await auth()
  if (!session?.user?.id) return null
  return usageFor(webCtx(session.user.id))
}
