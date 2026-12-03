import "server-only"

import { after } from "next/server"
import { eq, inArray } from "drizzle-orm"

import { db, basketItems, receiptItems } from "@/lib/db"
import { getProductImages, getProducts } from "@/lib/kiler/api"
import { isProductId } from "@/lib/products/types"
import { productLimiter } from "@/lib/security/rate-limit"
import { getUserLocationContext } from "@/lib/auth/location"

// Görseli olmadığı bilinen ürün; NULL her açılışta yeniden sorulurdu.
const NO_IMAGE = ""

const MAX_LOOKUPS = 12

const LOOKUP_BUDGET_MS = 3_000
const MIN_DETAIL_BUDGET_MS = 2_000

type ImageFillable = {
  id: string
  matchedProductId: string | null
  matchedImageUrl: string | null
}

type Target = "basket" | "receipt"

export async function withResolvedItemImages<T extends ImageFillable>(
  items: T[],
  target: Target,
  userId: string,
): Promise<T[]> {
  const pending = items.filter(
    (it) => it.matchedProductId && it.matchedImageUrl == null,
  )
  if (pending.length === 0) return items

  const resolved = new Map<string, string>()
  for (const it of pending) {
    const id = it.matchedProductId as string
    if (!isProductId(id)) resolved.set(id, NO_IMAGE)
  }

  const productIds = [
    ...new Set(pending.map((it) => it.matchedProductId as string)),
  ]
    .filter(isProductId)
    .slice(0, MAX_LOOKUPS)

  if (
    productIds.length > 0 &&
    (await productLimiter.limit(`user:${userId}`)).success
  ) {
    const started = Date.now()
    try {
      const images = await getProductImages(productIds, {
        timeoutMs: LOOKUP_BUDGET_MS,
      })
      for (const [id, url] of images) resolved.set(id, url ?? NO_IMAGE)

      const unknown = productIds.filter((id) => !resolved.has(id))
      const remaining = LOOKUP_BUDGET_MS - (Date.now() - started)
      if (unknown.length > 0 && remaining >= MIN_DETAIL_BUDGET_MS) {
        const loc = await getUserLocationContext()
        const details = await getProducts(unknown, loc, {
          lane: "interactive",
          timeoutMs: remaining,
        })
        for (const [id, detail] of details) {
          resolved.set(id, detail?.imageUrl ?? NO_IMAGE)
        }
      }
    } catch (err) {
      console.error("[item-images] lookup failed", err)
    }
  }
  if (resolved.size === 0) return items

  after(() => persist(target, pending, resolved))

  return items.map((it) => {
    const url = it.matchedProductId
      ? resolved.get(it.matchedProductId)
      : undefined
    if (url === undefined) return it
    return { ...it, matchedImageUrl: url || null }
  })
}

async function persist(
  target: Target,
  pending: ImageFillable[],
  resolved: Map<string, string>,
): Promise<void> {
  const table = target === "basket" ? basketItems : receiptItems

  const byUrl = new Map<string, string[]>()
  for (const item of pending) {
    const url = item.matchedProductId
      ? resolved.get(item.matchedProductId)
      : undefined
    if (url === undefined) continue
    const ids = byUrl.get(url)
    if (ids) ids.push(item.id)
    else byUrl.set(url, [item.id])
  }

  try {
    await Promise.all(
      [...byUrl].map(([url, ids]) =>
        db
          .update(table)
          .set({ matchedImageUrl: url })
          .where(
            ids.length === 1 ? eq(table.id, ids[0]) : inArray(table.id, ids),
          ),
      ),
    )
  } catch (err) {
    console.error("[item-images] backfill write failed", err)
  }
}
