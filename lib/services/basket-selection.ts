import "server-only"
import { z } from "zod"

import {
  MatchResultSchema,
  OptimizationSummarySchema,
  type MatchResult,
  type OptimizationSummary,
} from "@/lib/ai/schemas"
import { computeOptimization } from "@/lib/ai/optimize"
import { buildMatchResult, resolveUserSelection } from "@/lib/ai/match-result"
import { searchAlias } from "@/lib/ai/normalize"
import { searchCandidatePool } from "@/lib/ai/tools"
import { verifyDiscountScopes } from "@/lib/ai/discount-scope"
import { getProducts } from "@/lib/kiler/api"
import type { ProductDetail } from "@/lib/products/types"
import { buildSummaryText } from "@/lib/assistant/summary-text"
import { applySelectionToParts } from "@/lib/assistant/selection-update"
import {
  findAssistantMessageByToolCall,
  updateMessageParts,
} from "@/lib/data/conversations"
import { updateSavedBasketSelection } from "@/lib/data/baskets"
import type { LocationContext } from "@/lib/location/context"
import { logError } from "@/lib/ai/telemetry"
import type { ServiceCtx } from "./context"

const productId = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/)

export const selectionInputSchema = z.object({
  conversationId: z.uuid(),
  toolCallId: z.string().min(1).max(64),
  itemIndex: z.number().int().min(0).max(199),
  productIds: z.array(productId).min(1).max(80),
})

export type SelectionInput = z.input<typeof selectionInputSchema>

const basketContextSchema = z.object({
  matches: z.array(MatchResultSchema),
  summary: OptimizationSummarySchema,
})

const MAX_EXTRA_PRODUCTS = 20

export type UpdateSelectionResult =
  | {
      ok: true
      matches: MatchResult[]
      summary: OptimizationSummary
      text: string
      /** Kayıtlı sepet de güncellendiyse id'si. */
      savedBasketId: string | null
      /** Kayıt vardı ama güncellenemedi. */
      savedBasketFailed: boolean
    }
  | {
      ok: false
      error: "invalid" | "not_found" | "no_products" | "rate_limited" | "failed"
    }

/**
 * Sepet Özeti'nde bir kalemin ürünlerini değiştirir, kartı yerinde günceller.
 * AI yok, kota yok; fiyat ve plan sunucuda konumla yeniden kurulur.
 */
export async function updateBasketItemSelection(
  ctx: ServiceCtx,
  loc: LocationContext,
  raw: SelectionInput,
  /** false: kayıtlı sepete dokunma (yazma izni olmayan MCP bağlantısı). */
  { updateSavedBasket = true }: { updateSavedBasket?: boolean } = {},
): Promise<UpdateSelectionResult> {
  const { userId } = ctx
  const parsed = selectionInputSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: "invalid" }
  const input = parsed.data

  const message = await findAssistantMessageByToolCall(
    input.conversationId,
    userId,
    input.toolCallId,
  )
  if (!message || !Array.isArray(message.parts)) {
    return { ok: false, error: "not_found" }
  }
  const parts = message.parts as Array<{
    type: string
    toolCallId?: string
    state?: string
    output?: unknown
  }>
  const contextPart = parts.find(
    (p) =>
      p.type === "tool-basketContext" &&
      p.toolCallId === input.toolCallId &&
      p.state === "output-available",
  )
  const context = basketContextSchema.safeParse(contextPart?.output)
  if (!context.success) return { ok: false, error: "not_found" }

  const { matches } = context.data
  const match = matches[input.itemIndex]
  if (!match) return { ok: false, error: "invalid" }

  try {
    // Eski kayıtlarda havuz sorgusu yok; aynı kuralla (takma ad önce) kurulur.
    const poolQuery =
      match.selection?.poolQuery ?? searchAlias(match.searchQuery) ?? match.searchQuery
    const { hits: pool } = await searchCandidatePool(poolQuery, loc)

    const inPool = new Set(pool.map((h) => h.productId))
    const missing = [...new Set(input.productIds)]
      .filter((id) => !inPool.has(id))
      .slice(0, MAX_EXTRA_PRODUCTS)
    let extras: ProductDetail[] = []
    if (missing.length > 0) {
      try {
        const found = await getProducts(missing, loc, { lane: "interactive", userId })
        extras = [...found.values()].filter(
          (d): d is ProductDetail => d !== null && d.markets.length > 0,
        )
      } catch (err) {
        logError("[basket-selection] product fetch failed", err)
      }
    }
    const hits = [...pool, ...extras]

    const aiSizeMismatch = match.selection?.aiSizeMismatch ?? match.sizeMismatch
    const user = resolveUserSelection(input.productIds, hits, {
      previousPrimaryId: match.bestMatch?.productId ?? null,
      aiSizeMismatch,
    })
    if (user.acceptedProductIds.length === 0) {
      return { ok: false, error: "no_products" }
    }

    // Kullanıcı tam olarak asistanın kümesine döndüyse seçim yeniden asistanındır.
    const aiIds = match.selection?.aiAcceptedProductIds ?? []
    const backToAi =
      aiIds.length > 0 &&
      aiIds.length === user.acceptedProductIds.length &&
      aiIds.every((id) => user.acceptedProductIds.includes(id))

    const built = buildMatchResult({
      item: {
        name: match.rawName,
        searchQuery: match.searchQuery,
        quantity: match.quantity,
        unit: match.unit,
        note: match.note ?? null,
      },
      outcome: { kind: "hit", hits, query: poolQuery },
      selection: user,
      ai: {
        primaryProductId: null,
        acceptedProductIds: aiIds,
        sizeMismatch: aiSizeMismatch,
      },
      userAcceptedProductIds: backToAi ? null : user.acceptedProductIds,
    })
    const [updated] = await verifyDiscountScopes([built], loc, { userId })

    const nextMatches = matches.map((m, i) => (i === input.itemIndex ? updated : m))
    const summary = computeOptimization(nextMatches)
    const text = buildSummaryText(summary, nextMatches)

    const nextParts = applySelectionToParts(parts, input.toolCallId, {
      matches: nextMatches,
      summary,
      text,
    })
    if (!nextParts) return { ok: false, error: "not_found" }
    await updateMessageParts(message.id, input.conversationId, nextParts)

    // Mesaj yazıldıktan sonra kayıt düşerse kart doğrudur, kayıt eski kalır.
    let savedBasketId: string | null = null
    let savedBasketFailed = false
    if (updateSavedBasket) {
      try {
        savedBasketId = await updateSavedBasketSelection({
          userId,
          conversationId: input.conversationId,
          toolCallId: input.toolCallId,
          itemIndex: input.itemIndex,
          match: updated,
          summary,
        })
      } catch (err) {
        logError("[basket-selection] saved basket update failed", err)
        savedBasketFailed = true
      }
    }

    console.log(
      `[basket-selection] item updated accepted=${user.acceptedProductIds.length} extras=${extras.length} backToAi=${backToAi}`,
    )
    return { ok: true, matches: nextMatches, summary, text, savedBasketId, savedBasketFailed }
  } catch (err) {
    logError("[basket-selection] update failed", err)
    return { ok: false, error: "failed" }
  }
}
