import "server-only"

import type { AiCallOptions } from "@/lib/ai/models"
import { lookupProducts, suggestQueries, type LookupProgress } from "@/lib/ai/tools"
import { computeOptimization } from "@/lib/ai/optimize"
import type { CarriedSelection } from "@/lib/ai/match-result"
import { packageSizeOf } from "@/lib/ai/effective-cost"
import { buildSummaryText } from "@/lib/assistant/summary-text"
import {
  buildReceiptComparisonText,
  computeReceiptComparison,
} from "@/lib/assistant/receipt-comparison"
import type {
  MatchResult,
  OptimizationSummary,
  ParsedItem,
  ReceiptComparison,
} from "@/lib/ai/schemas"
import type { LocationContext } from "@/lib/location/context"
import type { ServiceCtx } from "./context"

// Web onay turu ve MCP aynı hattı çalıştırır. Akış (tool chunk'ları) çağıranda
// kalır; buradaki fonksiyonlar iptal edilirse null döner.

export type ListItem = {
  rawName: string
  searchQuery: string
  quantity: number
  unit: ParsedItem["unit"]
  note?: string | null
}

export type ReceiptLine = {
  rawName: string
  searchQuery: string
  quantity: number
  unit: ParsedItem["unit"]
  unitPrice: number | null
  totalPrice: number | null
}

type RunOptions = {
  loc: LocationContext
  ai: AiCallOptions
  onProgress?: (p: LookupProgress) => void
}

export function listToParsedItems(items: ListItem[]): ParsedItem[] {
  return items.map((it) => ({
    name: it.rawName,
    searchQuery: it.searchQuery,
    quantity: it.quantity,
    unit: it.unit,
    note: it.note?.trim() || null,
  }))
}

// Fişte quantity adettir (karşılaştırma onu kullanır); eşleştirme aynı boyutu
// seçsin diye boyut satırın adından okunur.
export function receiptToParsedItems(items: ReceiptLine[]): ParsedItem[] {
  return items.map((it) => ({
    name: it.rawName,
    searchQuery: it.searchQuery,
    ...(packageSizeOf(it.rawName) ?? { quantity: it.quantity, unit: it.unit }),
  }))
}

export type PricingResult = {
  matches: MatchResult[]
  summary: OptimizationSummary
  text: string
}

export async function priceShoppingList(
  ctx: ServiceCtx,
  parsedItems: ParsedItem[],
  opts: RunOptions & { carried?: ReadonlyMap<string, CarriedSelection> },
): Promise<PricingResult | null> {
  const { matches: found } = await lookupProducts(
    parsedItems,
    opts.loc,
    opts.ai,
    opts.carried,
    ctx.userId,
    opts.onProgress,
  )
  if (opts.ai.signal?.aborted) return null
  // Eşleşmeyen kalemlere "… mı demek istedin?" önerisi.
  const matches = await suggestQueries(found, opts.loc, opts.ai, ctx.userId)
  if (opts.ai.signal?.aborted) return null
  const summary = computeOptimization(matches)
  return { matches, summary, text: buildSummaryText(summary, matches) }
}

export type ReceiptCompareResult = PricingResult & { comparison: ReceiptComparison }

export async function compareReceipt(
  ctx: ServiceCtx,
  receipt: { items: ReceiptLine[]; purchaseDate: string | null },
  parsedItems: ParsedItem[],
  opts: RunOptions,
): Promise<ReceiptCompareResult | null> {
  // Eşleşmeyenler karşılaştırma tablosunda kalır; öneri yok.
  const { matches } = await lookupProducts(
    parsedItems,
    opts.loc,
    opts.ai,
    undefined,
    ctx.userId,
    opts.onProgress,
  )
  if (opts.ai.signal?.aborted) return null
  const summary = computeOptimization(matches)
  const comparison = computeReceiptComparison(
    receipt.items,
    matches,
    receipt.purchaseDate ?? null,
  )
  return { matches, summary, comparison, text: buildReceiptComparisonText(comparison) }
}
