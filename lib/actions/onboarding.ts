"use server"

import { auth } from "@/auth"
import { webCtx } from "@/lib/services/context"
import * as profile from "@/lib/services/profile"

export async function completeOnboarding(): Promise<{ ok: boolean }> {
  const session = await auth()
  if (!session?.user?.id) return { ok: false }
  await profile.completeOnboarding(webCtx(session.user.id))
  return { ok: true }
}
