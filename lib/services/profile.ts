import "server-only"
import { eq } from "drizzle-orm"
import { z } from "zod"

import { db, users } from "@/lib/db"
import type { BillingInterval } from "@/lib/polar/client"
import { getUsage, type UsageSnapshot } from "@/lib/usage/usage"
import type { ServiceCtx } from "./context"

const nameSchema = z
  .string()
  .trim()
  .min(1, "Ad boş olamaz")
  .max(80, "Ad en fazla 80 karakter olabilir")

export async function updateProfileName(
  ctx: ServiceCtx,
  name: string,
): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  const parsed = nameSchema.safeParse(name)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Geçersiz ad." }
  }
  await db.update(users).set({ name: parsed.data }).where(eq(users.id, ctx.userId))
  return { ok: true, name: parsed.data }
}

export type SubscriptionInfo = {
  plan: "free" | "pro"
  status: string | null
  interval: BillingInterval | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  hasCustomer: boolean
}

export async function getSubscription(
  ctx: ServiceCtx,
): Promise<SubscriptionInfo | null> {
  const [row] = await db
    .select({
      plan: users.plan,
      status: users.subscriptionStatus,
      interval: users.subscriptionInterval,
      currentPeriodEnd: users.subscriptionCurrentPeriodEnd,
      cancelAtPeriodEnd: users.subscriptionCancelAtPeriodEnd,
      polarCustomerId: users.polarCustomerId,
    })
    .from(users)
    .where(eq(users.id, ctx.userId))
    .limit(1)
  if (!row) return null
  return {
    plan: row.plan,
    status: row.status,
    interval: row.interval,
    currentPeriodEnd: row.currentPeriodEnd?.toISOString() ?? null,
    cancelAtPeriodEnd: row.cancelAtPeriodEnd,
    hasCustomer: Boolean(row.polarCustomerId),
  }
}

export async function getUsageSnapshot(ctx: ServiceCtx): Promise<UsageSnapshot> {
  return getUsage(ctx.userId)
}
