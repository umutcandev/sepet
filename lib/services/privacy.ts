import "server-only"
import { eq } from "drizzle-orm"

import { db, baskets, conversations, receipts } from "@/lib/db"
import type { ServiceCtx } from "./context"
import { deleteBaskets } from "./baskets"
import { deleteConversations } from "./conversations"
import { deleteReceipts } from "./receipts"

// Fiş görsellerinin R2 temizliği deleteReceipts'te.

export async function clearAllConversations(ctx: ServiceCtx): Promise<{ deleted: number }> {
  const rows = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(eq(conversations.userId, ctx.userId))
  if (rows.length === 0) return { deleted: 0 }
  const { deleted } = await deleteConversations(ctx, rows.map((r) => r.id))
  return { deleted }
}

export async function clearAllBaskets(ctx: ServiceCtx): Promise<{ deleted: number }> {
  const rows = await db
    .select({ id: baskets.id })
    .from(baskets)
    .where(eq(baskets.userId, ctx.userId))
  if (rows.length === 0) return { deleted: 0 }
  const { deleted } = await deleteBaskets(ctx, rows.map((r) => r.id))
  return { deleted }
}

export async function clearAllReceipts(ctx: ServiceCtx): Promise<{ deleted: number }> {
  const rows = await db
    .select({ id: receipts.id })
    .from(receipts)
    .where(eq(receipts.userId, ctx.userId))
  if (rows.length === 0) return { deleted: 0 }
  const { deleted } = await deleteReceipts(ctx, rows.map((r) => r.id))
  return { deleted }
}
