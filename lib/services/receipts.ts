import "server-only"
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  ilike,
  inArray,
  or,
  sql,
} from "drizzle-orm"
import { db, receipts, receiptItems } from "@/lib/db"
import { ownedConversationId } from "@/lib/data/conversations"
import { getReceiptDetail } from "@/lib/data/receipts"
import {
  deleteReceiptObject,
  isOwnedReceiptKey,
  isOwnedReceiptUrl,
} from "@/lib/storage/r2"
import { escapeLike, isUuid } from "@/lib/utils"
import { getUserPlan } from "@/lib/usage/usage"
import { planLimit } from "@/lib/usage/limits"
import { withUserLock } from "@/lib/security/user-lock"
import { MAX_APPROVAL_ITEMS } from "@/lib/assistant/approval-limits"
import { isProductId } from "@/lib/products/types"
import { formatMarketName } from "@/lib/markets/registry"
import { type ReceiptSort, DEFAULT_RECEIPT_SORT } from "@/lib/receipt-sort"
import { OCR_MODEL_NAME } from "@/lib/ai/models"
import { OptimizationSummarySchema } from "@/lib/ai/schemas"
import type {
  MatchResult,
  OptimizationSummary,
  ReceiptComparison,
  ReceiptOCRItem,
} from "@/lib/ai/schemas"
import type { SearchRange, ServiceCtx } from "./context"

const PAGE_SIZE = 20
const SEARCH_LIMIT = 200
const BULK_DELETE_CHUNK = 100

export type ReceiptListItem = {
  id: string
  name: string | null
  marketName: string | null
  purchaseDate: Date | null
  createdAt: Date
  totalAmount: string | null
  bestSingleMarket: string | null
  bestSingleTotal: string | null
  potentialSavingsTL: string | null
  hasImage: boolean
}

const listColumns = {
  hasImage: sql<boolean>`${receipts.imageR2Key} is not null`,
  id: receipts.id,
  name: receipts.name,
  marketName: receipts.marketName,
  purchaseDate: receipts.purchaseDate,
  createdAt: receipts.createdAt,
  totalAmount: receipts.totalAmount,
  bestSingleMarket: receipts.bestSingleMarket,
  bestSingleTotal: receipts.bestSingleTotal,
  potentialSavingsTL: receipts.potentialSavingsTL,
} as const

function orderByForSort(sort: ReceiptSort) {
  const lowerMarket = sql`lower(${receipts.marketName})`
  switch (sort) {
    case "date_asc":
      return [asc(receipts.createdAt), asc(receipts.id)]
    case "market_asc":
      return [asc(lowerMarket), asc(receipts.id)]
    case "market_desc":
      return [desc(lowerMarket), asc(receipts.id)]
    case "date_desc":
    default:
      return [desc(receipts.createdAt), asc(receipts.id)]
  }
}

export type SaveReceiptInput = {
  name?: string | null
  /** Web'de Sepet'in okuduğu fiş görseli; MCP'de görseli istemci okur → null. */
  image: { url: string; r2Key: string } | null
  marketName: string | null
  purchaseDate: string | null
  totalAmount: number | null
  items: ReceiptOCRItem[]
  summary: OptimizationSummary
  matches: MatchResult[]
  comparison: ReceiptComparison
  conversationId?: string | null
  sourceToolCallId?: string | null
}

export type SaveReceiptResult =
  | { ok: true; id: string }
  | { ok: false; reason: "storage_limit_reached" }

function autoReceiptName(marketName: string | null): string {
  const fmt = new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  })
  return `${marketName ?? "Fiş"} · ${fmt.format(new Date())}`
}

export async function saveReceipt(
  ctx: ServiceCtx,
  input: SaveReceiptInput,
): Promise<SaveReceiptResult> {
  const { userId } = ctx
  if (!Array.isArray(input.items) || input.items.length > MAX_APPROVAL_ITEMS) {
    throw new Error("too_many_items")
  }
  const conversationId = await ownedConversationId(input.conversationId, userId)
  const sourceToolCallId = conversationId ? input.sourceToolCallId ?? null : null

  // Key ve URL istemciden gelir: yalnız kullanıcının kendi R2 klasörü (IDOR).
  if (input.image) {
    if (!isOwnedReceiptKey(input.image.r2Key, userId)) {
      throw new Error("invalid_image_key")
    }
    if (!isOwnedReceiptUrl(input.image.url, userId)) {
      throw new Error("invalid_image_url")
    }
  }

  if (conversationId && sourceToolCallId) {
    const [existing] = await db
      .select({ id: receipts.id })
      .from(receipts)
      .where(
        and(
          eq(receipts.userId, userId),
          eq(receipts.conversationId, conversationId),
          eq(receipts.sourceToolCallId, sourceToolCallId),
        ),
      )
      .limit(1)
    if (existing) return { ok: true, id: existing.id }
  }

  const receiptLimit = planLimit(await getUserPlan(userId), "savedReceipts")
  const summary = OptimizationSummarySchema.parse(input.summary)

  // MCP istemcisi de OCR'daki gibi büyük harfli ad gönderebilir.
  const marketName = formatMarketName(input.marketName)
  const trimmedName = input.name?.trim()
  const name =
    trimmedName && trimmedName.length > 0
      ? trimmedName
      : autoReceiptName(marketName)

  const bestSingle =
    summary.singleMarket.itemCount > 0 ? summary.singleMarket : null

  // Basılı genel toplam; okunamadıysa satır tutarlarının toplamı.
  const lineTotalsSum = input.comparison.items.reduce(
    (sum, i) => sum + (i.receiptTotalPrice ?? 0),
    0,
  )
  const totalAmount =
    input.totalAmount ?? (lineTotalsSum > 0 ? lineTotalsSum : null)

  const isStale = !!input.comparison.staleness?.isStale
  const persistedSavings = isStale ? 0 : input.comparison.totalSavingsTL

  const insertRow = async () => {
    if (receiptLimit !== null) {
      const [row] = await db
        .select({ value: count() })
        .from(receipts)
        .where(eq(receipts.userId, userId))
      if ((row?.value ?? 0) >= receiptLimit) return "limit" as const
    }
    const [row] = await db
      .insert(receipts)
      .values({
        userId,
        conversationId,
        sourceToolCallId,
        name,
        marketName,
        purchaseDate: input.purchaseDate ? new Date(input.purchaseDate) : null,
        totalAmount: totalAmount != null ? totalAmount.toFixed(2) : null,
        imageUrl: input.image?.url ?? null,
        imageR2Key: input.image?.r2Key ?? null,
        ocrModel: input.image ? OCR_MODEL_NAME : null,
        source: input.image ? "web_ocr" : "mcp_client",
        bestSingleMarket: bestSingle?.market ?? null,
        bestSingleTotal: bestSingle ? bestSingle.total.toFixed(2) : null,
        potentialSavingsTL: persistedSavings.toFixed(2),
        summaryJson: summary,
      })
      .returning({ id: receipts.id })
    return row
  }
  const inserted =
    receiptLimit === null
      ? await insertRow()
      : await withUserLock(userId, "receipt", insertRow)

  if (inserted === "limit") return { ok: false, reason: "storage_limit_reached" }
  if (!inserted) throw new Error("insert_failed")

  if (input.items.length > 0) {
    // Fotoğraf ve marka karşılaştırmanın seçtiği ürünün kendisinden gelmeli.
    const enrichmentByProductId = new Map<
      string,
      {
        brand: string | null
        imageUrl: string | null
        lookupStatus: MatchResult["lookupStatus"]
      }
    >()
    for (const m of input.matches) {
      for (const opt of m.marketOptions ?? []) {
        enrichmentByProductId.set(opt.productId, {
          brand: null,
          imageUrl: opt.imageUrl ?? null,
          lookupStatus: m.lookupStatus,
        })
      }
      for (const p of [m.bestMatch, ...(m.alternatives ?? [])]) {
        if (!p) continue
        enrichmentByProductId.set(p.productId, {
          brand: p.brand,
          imageUrl: p.imageUrl,
          lookupStatus: m.lookupStatus,
        })
      }
    }
    const statusByRawName = new Map(
      input.matches.map((m) => [m.rawName, m.lookupStatus]),
    )

    await db.insert(receiptItems).values(
      input.items.map((it, idx) => {
        const comp = input.comparison.items[idx]
        const lineTotal =
          it.totalPrice ??
          (it.unitPrice != null ? it.unitPrice * it.quantity : null)
        const enrichment = comp?.matchedProductId
          ? enrichmentByProductId.get(comp.matchedProductId) ?? null
          : null
        return {
          receiptId: inserted.id,
          sortIndex: idx,
          rawName: it.rawName,
          searchQuery: it.searchQuery,
          quantity: it.quantity.toString(),
          unit: it.unit,
          receiptUnitPrice:
            comp?.receiptUnitPrice != null
              ? comp.receiptUnitPrice.toFixed(2)
              : it.unitPrice != null
                ? it.unitPrice.toFixed(2)
                : null,
          receiptTotalPrice: lineTotal != null ? lineTotal.toFixed(2) : null,
          matchedProductId: isProductId(comp?.matchedProductId)
            ? comp?.matchedProductId
            : null,
          matchedName: comp?.matchedName ?? null,
          matchedBrand: enrichment?.brand ?? null,
          matchedImageUrl: enrichment?.imageUrl ?? null,
          lookupStatus:
            enrichment?.lookupStatus ?? statusByRawName.get(it.rawName) ?? null,
          bestMarket: comp?.bestMarket ?? null,
          bestPrice: comp?.bestPrice != null ? comp.bestPrice.toFixed(2) : null,
          savingsTL: isStale
            ? null
            : comp?.savingsTL != null
              ? comp.savingsTL.toFixed(2)
              : null,
        }
      }),
    )
  }

  return { ok: true, id: inserted.id }
}

export async function getReceipt(ctx: ServiceCtx, id: string) {
  return getReceiptDetail(id, ctx.userId)
}

/** DB satırları silinir, R2 görselleri best-effort temizlenir. */
export async function deleteReceipts(
  ctx: ServiceCtx,
  ids: string[],
): Promise<{ deleted: number; ids: string[] }> {
  const valid = Array.from(new Set(ids)).filter((id) => isUuid(id))
  const deletedIds: string[] = []
  const keys: string[] = []

  for (let i = 0; i < valid.length; i += BULK_DELETE_CHUNK) {
    const rows = await db
      .delete(receipts)
      .where(
        and(
          inArray(receipts.id, valid.slice(i, i + BULK_DELETE_CHUNK)),
          eq(receipts.userId, ctx.userId),
        ),
      )
      .returning({ id: receipts.id, imageR2Key: receipts.imageR2Key })
    for (const r of rows) {
      deletedIds.push(r.id)
      if (r.imageR2Key) keys.push(r.imageR2Key)
    }
  }

  const results = await Promise.allSettled(keys.map((k) => deleteReceiptObject(k)))
  for (const res of results) {
    if (res.status === "rejected") {
      console.error("[deleteReceipts] R2 delete failed", res.reason)
    }
  }
  return { deleted: deletedIds.length, ids: deletedIds }
}

export async function listReceiptsPaginated(
  ctx: ServiceCtx,
  opts: { offset?: number; sort?: ReceiptSort; pageSize?: number } = {},
): Promise<{ items: ReceiptListItem[]; hasMore: boolean }> {
  const pageSize = opts.pageSize ?? PAGE_SIZE
  const items = await db
    .select(listColumns)
    .from(receipts)
    .where(eq(receipts.userId, ctx.userId))
    .orderBy(...orderByForSort(opts.sort ?? DEFAULT_RECEIPT_SORT))
    .limit(pageSize + 1)
    .offset(opts.offset ?? 0)
  const hasMore = items.length > pageSize
  if (hasMore) items.pop()
  return { items, hasMore }
}

/** Fiş adı, market adı ya da kalem adlarında geçenler. */
export async function searchReceipts(
  ctx: ServiceCtx,
  query: string,
  sort: ReceiptSort = DEFAULT_RECEIPT_SORT,
  range: SearchRange = { offset: 0, limit: SEARCH_LIMIT },
): Promise<ReceiptListItem[]> {
  const q = query.trim()
  if (!q || q.length > 100) return []
  const pattern = `%${escapeLike(q)}%`

  const itemMatch = exists(
    db
      .select({ one: sql`1` })
      .from(receiptItems)
      .where(
        and(
          eq(receiptItems.receiptId, receipts.id),
          or(
            ilike(receiptItems.rawName, pattern),
            ilike(receiptItems.matchedName, pattern),
          ),
        ),
      ),
  )

  return db
    .select(listColumns)
    .from(receipts)
    .where(
      and(
        eq(receipts.userId, ctx.userId),
        or(
          ilike(receipts.name, pattern),
          ilike(receipts.marketName, pattern),
          itemMatch,
        ),
      ),
    )
    .orderBy(...orderByForSort(sort))
    .offset(range.offset)
    .limit(range.limit)
}
