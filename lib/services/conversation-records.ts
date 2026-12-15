import "server-only"
import { z } from "zod"

import {
  MatchResultSchema,
  OptimizationSummarySchema,
  ReceiptComparisonSchema,
  UNIT_VALUES,
} from "@/lib/ai/schemas"
import { findAssistantMessageByToolCall } from "@/lib/data/conversations"
import type { ServiceCtx } from "./context"
import { saveBasket, type SaveBasketResult } from "./baskets"
import { saveReceipt, type SaveReceiptResult } from "./receipts"

// Kaydedilecek eşleşme/özet istemciden değil, sohbet kaydının kendisinden okunur.

type ToolPart = { type: string; toolCallId?: string; state?: string; output?: unknown }

async function toolOutput(
  ctx: ServiceCtx,
  conversationId: string,
  toolCallId: string,
  type: string,
): Promise<unknown | null> {
  const message = await findAssistantMessageByToolCall(conversationId, ctx.userId, toolCallId)
  if (!message || !Array.isArray(message.parts)) return null
  const part = (message.parts as ToolPart[]).find(
    (p) => p.type === type && p.toolCallId === toolCallId && p.state === "output-available",
  )
  return part?.output ?? null
}

const itemSchema = z.object({
  rawName: z.string(),
  searchQuery: z.string(),
  quantity: z.number(),
  unit: z.enum(UNIT_VALUES),
})

const basketContextSchema = z.object({
  items: z.array(itemSchema),
  matches: z.array(MatchResultSchema),
  summary: OptimizationSummarySchema,
})

export type BasketContext = z.infer<typeof basketContextSchema>

export async function getBasketContext(
  ctx: ServiceCtx,
  conversationId: string,
  toolCallId: string,
): Promise<BasketContext | null> {
  const parsed = basketContextSchema.safeParse(
    await toolOutput(ctx, conversationId, toolCallId, "tool-basketContext"),
  )
  return parsed.success ? parsed.data : null
}

const receiptPayloadSchema = z.object({
  comparison: ReceiptComparisonSchema,
  receiptContext: z.object({
    imageUrl: z.string().nullable(),
    imageR2Key: z.string().nullable(),
    marketName: z.string().nullable(),
    purchaseDate: z.string().nullable(),
    totalAmount: z.number().nullable(),
    items: z.array(
      itemSchema.extend({
        unitPrice: z.number().nullable(),
        totalPrice: z.number().nullable(),
      }),
    ),
  }),
  summary: OptimizationSummarySchema,
  matches: z.array(MatchResultSchema),
})

export type ReceiptPayload = z.infer<typeof receiptPayloadSchema>

export async function getReceiptComparison(
  ctx: ServiceCtx,
  conversationId: string,
  toolCallId: string,
): Promise<ReceiptPayload | null> {
  const parsed = receiptPayloadSchema.safeParse(
    await toolOutput(ctx, conversationId, toolCallId, "tool-receiptComparison"),
  )
  return parsed.success ? parsed.data : null
}

export async function saveBasketFromConversation(
  ctx: ServiceCtx,
  input: { conversationId: string; toolCallId: string; name: string | null },
): Promise<SaveBasketResult | null> {
  const basket = await getBasketContext(ctx, input.conversationId, input.toolCallId)
  if (!basket) return null
  return saveBasket(ctx, {
    name: input.name,
    items: basket.items,
    matches: basket.matches,
    summary: basket.summary,
    conversationId: input.conversationId,
    sourceToolCallId: input.toolCallId,
  })
}

export async function saveReceiptFromConversation(
  ctx: ServiceCtx,
  input: { conversationId: string; toolCallId: string; name: string | null },
): Promise<SaveReceiptResult | null> {
  const data = await getReceiptComparison(ctx, input.conversationId, input.toolCallId)
  if (!data) return null
  const r = data.receiptContext
  return saveReceipt(ctx, {
    name: input.name,
    image: r.imageUrl && r.imageR2Key ? { url: r.imageUrl, r2Key: r.imageR2Key } : null,
    marketName: r.marketName,
    purchaseDate: r.purchaseDate,
    totalAmount: r.totalAmount,
    items: r.items,
    summary: data.summary,
    matches: data.matches,
    comparison: data.comparison,
    conversationId: input.conversationId,
    sourceToolCallId: input.toolCallId,
  })
}
