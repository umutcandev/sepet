import type { LocationContext } from "@/lib/location/context"
import { findMarket, getMarketDisplayName } from "@/lib/markets/registry"
import {
  isBarcode,
  isProductId,
  type MarketPrice,
  type ProductDetail,
  type ProductHit,
} from "@/lib/products/types"
import {
  KilerError,
  kilerErrorOf,
  kilerFetch,
  kilerJson,
  kilerLines,
  type KilerErrorCode,
} from "./client"
import { productImageUrl } from "./image"
import {
  DEPOT_ID_RE,
  DISCOUNT_SCOPES_MAX,
  DepotsNearbyResponseSchema,
  DiscountScopesResponseSchema,
  IMAGE_ID_RE,
  PRODUCTS_BATCH_MAX,
  ProductDetailSchema,
  ProductsBatchResponseSchema,
  SEARCH_BATCH_MAX_KEYS,
  SEARCH_BATCH_MAX_VARIANTS,
  SearchBatchLineSchema,
  SearchResponseSchema,
  type DiscountScopesRequest,
  type DiscountScopesResponse,
  type Lane,
  type LocationOnlyRequest,
  type MarketPrice as KilerMarketPrice,
  type ProductDetail as KilerProductDetail,
  type ProductHit as KilerProductHit,
  type ProductsBatchRequest,
  type SearchBatchRequest,
  type SearchRequest,
} from "./schemas"

export const PAGE_SIZE = 24

// Birden fazla markette satılan adaylar genelde ilk sayfalardan sonra geliyor.
export const POOL_PAGES = 3

const SINGLE_MS = 8_000
const PRODUCTS_BATCH_MS = 20_000
const DISCOUNT_SCOPES_MS = 10_000

const unknownMarkets = new Set<string>()

function marketName(key: string): string {
  if (
    !findMarket(key) &&
    !unknownMarkets.has(key) &&
    unknownMarkets.size < 50
  ) {
    unknownMarkets.add(key)
    console.warn(`[Kiler] unknown market key ${JSON.stringify(key)}`)
  }
  return getMarketDisplayName(key)
}

function toHit(p: KilerProductHit): ProductHit {
  return {
    productId: p.productId,
    name: p.name,
    brand: p.brand,
    category: p.category,
    imageUrl:
      p.imageId && IMAGE_ID_RE.test(p.imageId)
        ? productImageUrl(p.imageId)
        : null,
    averagePrice: p.averagePrice,
    marketCount: p.marketCount,
    minPrice: p.minPrice,
    maxPrice: p.maxPrice,
  }
}

const toMarketPrice = (m: KilerMarketPrice): MarketPrice => ({
  ...m,
  market: marketName(m.market),
})

function toDetail(p: KilerProductDetail): ProductDetail {
  return {
    ...toHit(p),
    markets: p.markets.map(toMarketPrice),
    cachedAt: p.cachedAt,
  }
}

const round3 = (n: number) => Math.round(n * 1000) / 1000

function kilerLocation(loc: LocationContext) {
  return {
    lat: round3(loc.latitude),
    lng: round3(loc.longitude),
    distanceKm: loc.distance,
    depots: loc.depots
      .filter((d) => d.length > 0 && d.length <= 64)
      .slice(0, 500),
  }
}

const clampQuery = (q: string) => q.trim().replace(/\s+/g, " ").slice(0, 100)

async function orNotFound<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request
  } catch (err) {
    if (err instanceof KilerError && err.code === "not_found") return null
    throw err
  }
}

const chunks = <T>(xs: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(xs.length / size) }, (_, i) =>
    xs.slice(i * size, (i + 1) * size)
  )

export async function searchProducts(
  query: string,
  loc: LocationContext,
  opts: { page?: number } = {}
): Promise<{
  hits: ProductHit[]
  cached: boolean
  total: number | null
  page: number
  hasMore: boolean
}> {
  const q = clampQuery(query)
  const page = opts.page ?? 0
  if (q.length < 2) {
    return { hits: [], cached: false, total: 0, page, hasMore: false }
  }
  const body: SearchRequest = {
    location: kilerLocation(loc),
    q,
    page,
    pageSize: PAGE_SIZE,
  }
  const r = await kilerJson(
    "POST",
    "/v1/products/search",
    body,
    SearchResponseSchema,
    {
      deadlineMs: SINGLE_MS,
    }
  )
  return {
    hits: r.items.map(toHit),
    cached: r.cached,
    total: r.total,
    page: r.page,
    hasMore: r.hasMore,
  }
}

export async function searchProductDetails(
  query: string,
  loc: LocationContext,
  opts: { pages?: number } = {}
): Promise<{ details: ProductDetail[]; cached: boolean }> {
  const q = clampQuery(query)
  if (q.length < 2) return { details: [], cached: false }
  const body: SearchRequest = {
    location: kilerLocation(loc),
    q,
    pages: opts.pages ?? 1,
    pageSize: PAGE_SIZE,
    detail: true,
  }
  const r = await kilerJson(
    "POST",
    "/v1/products/search",
    body,
    SearchResponseSchema,
    {
      deadlineMs: SINGLE_MS,
    }
  )
  return {
    details: r.items.flatMap((p) => ("markets" in p ? [toDetail(p)] : [])),
    cached: r.cached,
  }
}

export type BatchQuery = { variants: string[]; pages?: number }

export type BatchResult =
  | {
      ok: true
      usedVariant: string | null
      items: ProductDetail[]
      stale: boolean
    }
  | { ok: false; code: KilerErrorCode }

const BATCH_RETRY_MIN_MS = 5_000

const isTimeout = (r: BatchResult) =>
  !r.ok && (r.code === "upstream_timeout" || r.code === "kiler_timeout")

export async function searchBatch(
  queries: BatchQuery[],
  loc: LocationContext,
  opts: {
    deadline: number
    userId?: string
    signal?: AbortSignal
    onSettled?: () => void
  }
): Promise<BatchResult[]> {
  const results: BatchResult[] = queries.map(() => ({
    ok: false,
    code: "kiler_timeout",
  }))
  const settled = queries.map(() => false)
  const settle = (i: number) => {
    if (settled[i]) return
    settled[i] = true
    opts.onSettled?.()
  }

  const variants = queries.map((q) =>
    [...new Set(q.variants.map(clampQuery))]
      .filter((v) => v.length >= 2)
      .slice(0, SEARCH_BATCH_MAX_VARIANTS)
  )
  const pending: number[] = []
  variants.forEach((v, i) => {
    if (v.length > 0) return pending.push(i)
    results[i] = { ok: false, code: "bad_request" }
    settle(i)
  })

  const send = async (indices: number[], final: boolean) => {
    const received = new Set<number>()
    try {
      const deadlineMs = opts.deadline - Date.now()
      if (deadlineMs <= 0) throw new KilerError("kiler_timeout", 0, null)
      const body: SearchBatchRequest = {
        location: kilerLocation(loc),
        queries: indices.map((i) => ({
          key: String(i),
          variants: variants[i],
          pages: queries[i].pages ?? POOL_PAGES,
          pageSize: PAGE_SIZE,
        })),
      }
      const res = await kilerFetch("POST", "/v1/products/search-batch", body, {
        deadlineMs,
        lane: "batch",
        userId: opts.userId,
        signal: opts.signal,
      })
      if (!res.ok) throw await kilerErrorOf(res)
      for await (const raw of kilerLines(res)) {
        const line = SearchBatchLineSchema.safeParse(raw)
        if (!line.success) continue
        if ("done" in line.data) break
        const i = Number(line.data.key)
        if (!indices.includes(i)) continue
        received.add(i)
        results[i] = line.data.ok
          ? {
              ok: true,
              usedVariant: line.data.usedVariant,
              items: line.data.items.map(toDetail),
              stale: line.data.stale,
            }
          : { ok: false, code: line.data.error.code }
        if (final || !isTimeout(results[i])) settle(i)
      }
    } catch (err) {
      const code: KilerErrorCode =
        err instanceof KilerError
          ? err.code === "bad_request"
            ? "internal"
            : err.code
          : err instanceof TypeError || err instanceof DOMException
            ? "kiler_timeout"
            : "internal"
      if (!opts.signal?.aborted) {
        console.error(`[Kiler] search-batch failed code=${code}`, err)
      }
      for (const i of indices) {
        if (!received.has(i)) results[i] = { ok: false, code }
      }
    }
  }

  const run = (indices: number[], final: boolean) =>
    Promise.all(
      chunks(indices, SEARCH_BATCH_MAX_KEYS).map((c) => send(c, final))
    )

  await run(pending, false)
  const retry = pending.filter((i) => isTimeout(results[i]))
  if (
    retry.length > 0 &&
    !opts.signal?.aborted &&
    opts.deadline - Date.now() >= BATCH_RETRY_MIN_MS
  ) {
    await run(retry, true)
  }
  results.forEach((_, i) => settle(i))
  return results
}

export async function getProduct(
  productId: string,
  loc: LocationContext
): Promise<ProductDetail | null> {
  if (!isProductId(productId)) return null
  const body: LocationOnlyRequest = { location: kilerLocation(loc) }
  const detail = await orNotFound(
    kilerJson(
      "POST",
      `/v1/products/${encodeURIComponent(productId)}`,
      body,
      ProductDetailSchema,
      { deadlineMs: SINGLE_MS }
    )
  )
  return detail && toDetail(detail)
}

export async function getProductByBarcode(
  barcode: string,
  loc: LocationContext
): Promise<ProductDetail | null> {
  if (!isBarcode(barcode)) return null
  const body: LocationOnlyRequest = { location: kilerLocation(loc) }
  const detail = await orNotFound(
    kilerJson(
      "POST",
      `/v1/products/by-barcode/${encodeURIComponent(barcode)}`,
      body,
      ProductDetailSchema,
      { deadlineMs: SINGLE_MS }
    )
  )
  return detail && toDetail(detail)
}

export async function getProducts(
  ids: string[],
  loc: LocationContext,
  opts: {
    lane: Lane
    userId?: string
    signal?: AbortSignal
    timeoutMs?: number
  }
): Promise<Map<string, ProductDetail | null>> {
  const out = new Map<string, ProductDetail | null>()
  const productIds = [...new Set(ids.filter(isProductId))].slice(
    0,
    PRODUCTS_BATCH_MAX
  )
  if (productIds.length === 0) return out
  const body: ProductsBatchRequest = {
    location: kilerLocation(loc),
    productIds,
    fields: "full",
  }
  const r = await kilerJson(
    "POST",
    "/v1/products/batch",
    body,
    ProductsBatchResponseSchema,
    {
      deadlineMs: opts.timeoutMs ?? PRODUCTS_BATCH_MS,
      lane: opts.lane,
      userId: opts.userId,
      signal: opts.signal,
    }
  )
  for (const row of r.results) {
    if (row.ok && "product" in row)
      out.set(row.productId, toDetail(row.product))
    else if (!row.ok && row.error.code === "not_found")
      out.set(row.productId, null)
  }
  return out
}

export async function getProductImages(
  ids: string[],
  opts: { timeoutMs: number }
): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>()
  const productIds = [...new Set(ids.filter(isProductId))].slice(
    0,
    PRODUCTS_BATCH_MAX
  )
  if (productIds.length === 0) return out
  const body: ProductsBatchRequest = { productIds, fields: "image" }
  const r = await kilerJson(
    "POST",
    "/v1/products/batch",
    body,
    ProductsBatchResponseSchema,
    { deadlineMs: opts.timeoutMs }
  )
  for (const row of r.results) {
    if (!row.ok) {
      if (row.error.code === "not_found") out.set(row.productId, null)
    } else if ("known" in row && row.known) {
      out.set(
        row.productId,
        row.imageId && IMAGE_ID_RE.test(row.imageId)
          ? productImageUrl(row.imageId)
          : null
      )
    }
  }
  return out
}

const MAX_IMAGE_REQUESTS = 200

export async function requestProductImages(ids: string[]): Promise<void> {
  const productIds = [...new Set(ids.filter(isProductId))].slice(
    0,
    MAX_IMAGE_REQUESTS
  )
  await Promise.all(
    chunks(productIds, PRODUCTS_BATCH_MAX).map((c) =>
      getProductImages(c, { timeoutMs: 3_000 }).catch((err: unknown) => {
        console.error("[Kiler] image request failed", err)
      })
    )
  )
}

export type NearbyDepot = {
  id: string
  market: string
  branch: string | null
  distance: number | null
  lat: number | null
  lng: number | null
}

export async function nearbyDepots(
  latitude: number,
  longitude: number,
  distanceKm: number
): Promise<NearbyDepot[]> {
  const body: LocationOnlyRequest = {
    location: { lat: round3(latitude), lng: round3(longitude), distanceKm },
  }
  const r = await kilerJson(
    "POST",
    "/v1/depots/nearby",
    body,
    DepotsNearbyResponseSchema,
    { deadlineMs: SINGLE_MS }
  )
  return r.depots.map((d) => ({
    id: d.id,
    market: marketName(d.market),
    branch: d.branch,
    distance: d.distanceKm,
    lat: d.lat,
    lng: d.lng,
  }))
}

export type DiscountScopeItem = DiscountScopesRequest["items"][number]

export async function discountScopes(
  items: DiscountScopeItem[],
  loc: LocationContext,
  opts: { userId?: string; signal?: AbortSignal } = {}
): Promise<DiscountScopesResponse["scopes"]> {
  const valid = items
    .filter(
      (it) =>
        isProductId(it.productId) &&
        DEPOT_ID_RE.test(it.depotId) &&
        Number.isFinite(it.price) &&
        it.price > 0 &&
        it.price <= 10_000_000
    )
    .slice(0, DISCOUNT_SCOPES_MAX)
  if (valid.length === 0) return []
  const body: DiscountScopesRequest = {
    location: kilerLocation(loc),
    items: valid,
  }
  const r = await kilerJson(
    "POST",
    "/v1/discount-scopes",
    body,
    DiscountScopesResponseSchema,
    {
      deadlineMs: DISCOUNT_SCOPES_MS,
      lane: "batch",
      userId: opts.userId,
      signal: opts.signal,
    }
  )
  return r.scopes
}
