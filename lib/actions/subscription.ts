"use server"

import { auth } from "@/auth"
import { webCtx } from "@/lib/services/context"
import * as profile from "@/lib/services/profile"

export type SubscriptionInfo = profile.SubscriptionInfo

/** Abonelik paneli için plan + Polar abonelik durumu. Giriş yoksa null. */
export async function getSubscription(): Promise<profile.SubscriptionInfo | null> {
  const session = await auth()
  if (!session?.user?.id) return null
  return profile.getSubscription(webCtx(session.user.id))
}
