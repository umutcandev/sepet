import "server-only"
import { and, asc, count, desc, eq, exists, ilike, inArray, or, sql } from "drizzle-orm"
import { db, baskets, basketItems } from "@/lib/db"
import { ownedConversationId } from "@/lib/data/conversations"
import {
  basketItemMatchFields,
  basketSummaryFields,
  getBasketDetail,
} from "@/lib/data/baskets"
import { escapeLike, isUuid } from "@/lib/utils"
import { getUserPlan } from "@/lib/usage/usage"
import { planLimit } from "@/lib/usage/limits"
import { withUserLock } from "@/lib/security/user-lock"
import { MAX_APPROVAL_ITEMS } from "@/lib/assistant/approval-limits"
import { type BasketSort, DEFAULT_BASKET_SORT } from "@/lib/basket-sort"
import { OptimizationSummarySchema } from "@/lib/ai/schemas"
import type {
  MatchResult,
  OptimizationSummary,
  ParsedItem,
} from "@/lib/ai/schemas"
import type { SearchRange, ServiceCtx } from "./context"

const PAGE_SIZE = 20
const SEARCH_LIMIT = 200
const BULK_DELETE_CHUNK = 100

export type BasketListItem = {
  id: string
  name: string
  createdAt: Date
  bestSingleMarket: string | null
  bestSingleTotal: string | null
  twoMarketSavingsTL: string | null
}

const listColumns = {
  id: baskets.id,
  name: baskets.name,
  createdAt: baskets.createdAt,
  bestSingleMarket: baskets.bestSingleMarket,
  bestSingleTotal: baskets.bestSingleTotal,
  twoMarketSavingsTL: baskets.twoMarketSavingsTL,
} as const

function orderByForSort(sort: BasketSort) {
  const lowerName = sql`lower(${baskets.name})`
  switch (sort) {
    case "date_asc":
      return [asc(baskets.createdAt), asc(baskets.id)]
    case "name_asc":
      return [asc(lowerName), asc(baskets.id)]
    case "name_desc":
      return [desc(lowerName), asc(baskets.id)]
    case "date_desc":
    default:
      return [desc(baskets.createdAt), asc(baskets.id)]
  }
}

export type SaveBasketInput = {
  name: string | null
  items: Array<{
    rawName: string
    searchQuery: string
    quantity: number
    unit: ParsedItem["unit"]
  }>
  matches: MatchResult[]
  summary: OptimizationSummary
  conversationId?: string | null
  sourceToolCallId?: string | null
}

export type SaveBasketResult =
  | { ok: true; id: string }
  | { ok: false; reason: "storage_limit_reached" }

function autoBasketName(): string {
  const fmt = new Intl.DateTimeFormat("tr-TR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  })
  return `Sepet · ${fmt.format(new Date())}`
}

// Konum tutmazsa ham adla ara; ikisi de tutmazsa null (yanlış fiyat yazmaktansa boş).
function matchForItem(
  matches: MatchResult[],
  rawName: string,
  idx: number,
): MatchResult | null {
  const positional = matches[idx]
  if (positional && positional.rawName === rawName) return positional
  return matches.find((m) => m.rawName === rawName) ?? null
}

export async function saveBasket(
  ctx: ServiceCtx,
  input: SaveBasketInput,
): Promise<SaveBasketResult> {
  const { userId } = ctx
  if (!Array.isArray(input.items) || input.items.length > MAX_APPROVAL_ITEMS) {
    throw new Error("too_many_items")
  }
  const conversationId = await ownedConversationId(input.conversationId, userId)
  const sourceToolCallId = conversationId ? input.sourceToolCallId ?? null : null

  // Aynı karttan ikinci kayıt oluşmasın.
  if (conversationId && sourceToolCallId) {
    const [existing] = await db
      .select({ id: baskets.id })
      .from(baskets)
      .where(
        and(
          eq(baskets.userId, userId),
          eq(baskets.conversationId, conversationId),
          eq(baskets.sourceToolCallId, sourceToolCallId),
        ),
      )
      .limit(1)
    if (existing) return { ok: true, id: existing.id }
  }

  const basketLimit = planLimit(await getUserPlan(userId), "savedBaskets")
  const trimmedName = input.name?.trim()
  const name = trimmedName && trimmedName.length > 0 ? trimmedName : autoBasketName()
  const summary = OptimizationSummarySchema.parse(input.summary)

  const insertRow = async () => {
    if (basketLimit !== null) {
      const [row] = await db
        .select({ value: count() })
        .from(baskets)
        .where(eq(baskets.userId, userId))
      if ((row?.value ?? 0) >= basketLimit) return "limit" as const
    }
    const [row] = await db
      .insert(baskets)
      .values({
        userId,
        conversationId,
        sourceToolCallId,
        name,
        ...basketSummaryFields(summary),
      })
      .returning({ id: baskets.id })
    return row
  }
  // Sayım + insert kilit altında: paralel çağrıyla tavan aşılamaz.
  const inserted =
    basketLimit === null
      ? await insertRow()
      : await withUserLock(userId, "basket", insertRow)

  if (inserted === "limit") return { ok: false, reason: "storage_limit_reached" }
  if (!inserted) throw new Error("insert_failed")

  if (input.items.length > 0) {
    await db.insert(basketItems).values(
      input.items.map((it, idx) => ({
        basketId: inserted.id,
        sortIndex: idx,
        rawName: it.rawName,
        searchQuery: it.searchQuery,
        quantity: it.quantity.toString(),
        unit: it.unit,
        ...basketItemMatchFields(matchForItem(input.matches, it.rawName, idx)),
      })),
    )
  }
  return { ok: true, id: inserted.id }
}

export async function getBasket(ctx: ServiceCtx, id: string) {
  return getBasketDetail(id, ctx.userId)
}

export async function deleteBaskets(
  ctx: ServiceCtx,
  ids: string[],
): Promise<{ deleted: number; ids: string[] }> {
  const valid = Array.from(new Set(ids)).filter((id) => isUuid(id))
  const deletedIds: string[] = []
  for (let i = 0; i < valid.length; i += BULK_DELETE_CHUNK) {
    const rows = await db
      .delete(baskets)
      .where(
        and(
          inArray(baskets.id, valid.slice(i, i + BULK_DELETE_CHUNK)),
          eq(baskets.userId, ctx.userId),
        ),
      )
      .returning({ id: baskets.id })
    deletedIds.push(...rows.map((r) => r.id))
  }
  return { deleted: deletedIds.length, ids: deletedIds }
}

export async function listBasketsPaginated(
  ctx: ServiceCtx,
  opts: { offset?: number; sort?: BasketSort; pageSize?: number } = {},
): Promise<{ items: BasketListItem[]; hasMore: boolean }> {
  const pageSize = opts.pageSize ?? PAGE_SIZE
  const items = await db
    .select(listColumns)
    .from(baskets)
    .where(eq(baskets.userId, ctx.userId))
    .orderBy(...orderByForSort(opts.sort ?? DEFAULT_BASKET_SORT))
    .limit(pageSize + 1)
    .offset(opts.offset ?? 0)
  const hasMore = items.length > pageSize
  if (hasMore) items.pop()
  return { items, hasMore }
}

/** Sepet adında ya da kalem adlarında geçenler. */
export async function searchBaskets(
  ctx: ServiceCtx,
  query: string,
  sort: BasketSort = DEFAULT_BASKET_SORT,
  range: SearchRange = { offset: 0, limit: SEARCH_LIMIT },
): Promise<BasketListItem[]> {
  const q = query.trim()
  if (!q || q.length > 100) return []
  const pattern = `%${escapeLike(q)}%`

  const itemMatch = exists(
    db
      .select({ one: sql`1` })
      .from(basketItems)
      .where(
        and(
          eq(basketItems.basketId, baskets.id),
          or(
            ilike(basketItems.rawName, pattern),
            ilike(basketItems.matchedName, pattern),
          ),
        ),
      ),
  )

  return db
    .select(listColumns)
    .from(baskets)
    .where(
      and(
        eq(baskets.userId, ctx.userId),
        or(ilike(baskets.name, pattern), itemMatch),
      ),
    )
    .orderBy(...orderByForSort(sort))
    .offset(range.offset)
    .limit(range.limit)
}
