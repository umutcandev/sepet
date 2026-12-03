/**
 * Kiler v1 sözleşmesi — istek ve cevap şemaları.
 *
 * Bu dosya Sepet'e birebir kopyalanır (Sepet'te `lib/kiler/schemas.ts`). Bu
 * yüzden:
 *   - Sadece `zod`'a bağlıdır, Kiler'in iç modüllerini import etmez.
 *   - Kaynağa dair hiçbir isim, alan, adres veya açıklama içermez. Atıf testi
 *     (`src/contract/contract.test.ts`) bunu her CI koşusunda doğrular.
 *
 * Sepet cevapları zod'un varsayılan (strip) modunda parse eder; bilinmeyen
 * alanlar atılır, bilinmeyen enum değerleri bilinen bir değere düşer. Böylece
 * `/v1` içindeki eklemeler Sepet'i kırmaz.
 */
import { z } from "zod"

// ─── Kimlikler ───

export const PRODUCT_ID_RE = /^[A-Za-z0-9_-]{1,32}$/
export const DEPOT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/
export const IMAGE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/
export const BARCODE_RE = /^\d{8,14}$/

export const ProductIdSchema = z.string().regex(PRODUCT_ID_RE)
export const DepotIdSchema = z.string().regex(DEPOT_ID_RE)
export const ImageIdSchema = z.string().regex(IMAGE_ID_RE)

/** Bilinen market anahtarları. Liste açık uçludur, yeni anahtar gelebilir. */
export const KNOWN_MARKET_KEYS = [
  "bim",
  "a101",
  "migros",
  "sok",
  "carrefoursa",
  "tarim_kredi",
  "hakmar",
] as const
export type KnownMarketKey = (typeof KNOWN_MARKET_KEYS)[number]
export const MarketKeySchema = z.string().min(1).max(64)
export type MarketKey = z.infer<typeof MarketKeySchema>

// ─── Hata zarfı ───

export const ERROR_CODES = [
  "bad_request",
  "auth_invalid",
  "not_found",
  "rate_limited",
  "upstream_blocked",
  "upstream_unavailable",
  "upstream_timeout",
  "internal",
] as const
export type ErrorCode = (typeof ERROR_CODES)[number]

/** Bilinmeyen hata kodu `internal`'a düşer. */
export const ErrorCodeSchema = z.enum(ERROR_CODES).catch("internal")

export const ErrorEnvelopeSchema = z.object({
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string(),
    retryable: z.boolean(),
  }),
  requestId: z.string(),
})
export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>

/** Batch satırlarındaki kısa hata nesnesi. */
export const ItemErrorSchema = z.object({
  code: ErrorCodeSchema,
  retryable: z.boolean(),
})
export type ItemError = z.infer<typeof ItemErrorSchema>

// ─── Konum ───

export const LocationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /**
   * Km. Tamsayıya yuvarlanıp 1–10 aralığına çekilir (Sepet'in bugünkü
   * davranışı). Varsayılan: `depots/nearby` için 10, diğer uçlar için 5.
   */
  distanceKm: z
    .number()
    .min(0)
    .max(1000)
    .transform((n) => Math.min(10, Math.max(1, Math.round(n))))
    .optional(),
  /**
   * Doluysa fiyatlar tam bu şubelerle sınırlanır. Boşsa Kiler koordinattan
   * çözer. Şube kimliği biçimine uymayan değerler (eski kayıtlar) hata
   * vermez, sessizce atlanır.
   */
  depots: z.array(z.string().min(1).max(64)).max(500).optional(),
})
export type Location = z.infer<typeof LocationSchema>

// ─── Veri modelleri ───

export const DepotSchema = z.object({
  id: z.string(),
  market: MarketKeySchema,
  branch: z.string().nullable(),
  distanceKm: z.number().nullable(),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
})
export type Depot = z.infer<typeof DepotSchema>

export const UNIT_BASES = ["l", "kg", "adet"] as const
export const UnitBaseSchema = z.enum(UNIT_BASES).nullable().catch(null)

export const MarketPriceSchema = z.object({
  market: MarketKeySchema,
  price: z.number(),
  regularPrice: z.number().nullable(),
  priceModifiedAt: z.string().nullable(),
  depotId: z.string().nullable(),
  depotName: z.string().nullable(),
  depotCoords: z.object({ lat: z.number(), lng: z.number() }).nullable(),
  unitPrice: z.string().nullable(),
  unitPriceValue: z.number().nullable(),
  unitBase: UnitBaseSchema,
})
export type MarketPrice = z.infer<typeof MarketPriceSchema>

export const IMAGE_STATUSES = ["ready", "pending", "missing"] as const
export type ImageStatus = (typeof IMAGE_STATUSES)[number]
/** Bilinmeyen durum `pending`'e düşer. `imageId` null ise null. */
export const ImageStatusSchema = z.enum(IMAGE_STATUSES).nullable().catch("pending")

export const ProductHitSchema = z.object({
  productId: z.string(),
  name: z.string(),
  brand: z.string().nullable(),
  category: z.string().nullable(),
  /** null: ürünün görseli yok (kalıcı). Doluysa görsel var, üretilmemiş olsa bile. */
  imageId: z.string().nullable(),
  imageStatus: ImageStatusSchema,
  averagePrice: z.number().nullable(),
  marketCount: z.number().int(),
  minPrice: z.number().nullable(),
  maxPrice: z.number().nullable(),
  cachedAt: z.string(),
  stale: z.boolean(),
})
export type ProductHit = z.infer<typeof ProductHitSchema>

export const ProductDetailSchema = ProductHitSchema.extend({
  /** Fiyata göre artan, market başına tek kayıt. */
  markets: z.array(MarketPriceSchema),
})
export type ProductDetail = z.infer<typeof ProductDetailSchema>

export const DISCOUNT_SCOPES = ["chain", "branch", "unknown"] as const
export type DiscountScope = (typeof DISCOUNT_SCOPES)[number]
export const DiscountScopeSchema = z.enum(DISCOUNT_SCOPES).catch("unknown")

// ─── İstekler ───

export const LANES = ["interactive", "batch"] as const
export type Lane = (typeof LANES)[number]

/** Sorgu metni ham hâliyle sınırlanır; 2–100 kuralı normalizasyondan sonra uygulanır. */
const RawQuerySchema = z.string().max(1000)

export const MAX_PAGE = 40

export const SearchRequestSchema = z
  .object({
    location: LocationSchema,
    q: RawQuerySchema,
    page: z.number().int().min(0).max(MAX_PAGE).default(0),
    pageSize: z.number().int().min(1).max(24).default(24),
    pages: z.number().int().min(1).max(5).default(1),
    detail: z.boolean().default(false),
  })
  .refine((r) => r.page + r.pages - 1 <= MAX_PAGE, {
    message: "page + pages - 1 must be <= 40",
    path: ["pages"],
  })
export type SearchRequest = z.input<typeof SearchRequestSchema>

export const SEARCH_BATCH_MAX_KEYS = 20
export const SEARCH_BATCH_MAX_VARIANTS = 4

export const SearchBatchRequestSchema = z
  .object({
    location: LocationSchema,
    queries: z
      .array(
        z.object({
          key: z
            .string()
            .min(1)
            .max(64)
            .regex(/^[^\u0000-\u001f\u007f]+$/),
          /** En fazla 4 geçerli varyant denenir; geçersizler atlanır. */
          variants: z.array(z.string().max(1000)).min(1).max(16),
          pages: z.number().int().min(1).max(5).default(3),
          pageSize: z.number().int().min(1).max(24).default(24),
        }),
      )
      .min(1)
      .max(SEARCH_BATCH_MAX_KEYS),
  })
  .refine((r) => new Set(r.queries.map((q) => q.key)).size === r.queries.length, {
    message: "keys must be unique",
    path: ["queries"],
  })
export type SearchBatchRequest = z.input<typeof SearchBatchRequestSchema>

export const PRODUCTS_BATCH_MAX = 20

export const ProductsBatchRequestSchema = z
  .object({
    location: LocationSchema.optional(),
    productIds: z.array(ProductIdSchema).min(1).max(PRODUCTS_BATCH_MAX),
    fields: z.enum(["full", "image"]).default("full"),
  })
  .refine((r) => r.fields === "image" || r.location !== undefined, {
    message: "location is required when fields is full",
    path: ["location"],
  })
export type ProductsBatchRequest = z.input<typeof ProductsBatchRequestSchema>

export const LocationOnlyRequestSchema = z.object({ location: LocationSchema })
export type LocationOnlyRequest = z.input<typeof LocationOnlyRequestSchema>

export const DISCOUNT_SCOPES_MAX = 12

export const DiscountScopesRequestSchema = z.object({
  location: LocationSchema,
  /** Kiler önce (productId, depotId) çiftlerini tekilleştirir, sonra 12'ye keser. */
  items: z
    .array(
      z.object({
        productId: ProductIdSchema,
        depotId: DepotIdSchema,
        price: z.number().positive().max(10_000_000),
      }),
    )
    .min(1)
    .max(200),
})
export type DiscountScopesRequest = z.input<typeof DiscountScopesRequestSchema>

// ─── Cevaplar ───

export const SearchResponseSchema = z.object({
  items: z.array(z.union([ProductDetailSchema, ProductHitSchema])),
  total: z.number().int().nullable(),
  page: z.number().int(),
  hasMore: z.boolean(),
  cached: z.boolean(),
})
export type SearchResponse = z.infer<typeof SearchResponseSchema>

export const SearchBatchLineSchema = z.union([
  z.object({
    key: z.string(),
    ok: z.literal(true),
    usedVariant: z.string().nullable(),
    pageSize: z.number().int(),
    pages: z.number().int(),
    items: z.array(ProductDetailSchema),
    total: z.number().int().nullable(),
    hasMore: z.boolean(),
    stale: z.boolean(),
  }),
  z.object({ key: z.string(), ok: z.literal(false), error: ItemErrorSchema }),
  z.object({ done: z.literal(true) }),
])
export type SearchBatchLine = z.infer<typeof SearchBatchLineSchema>

export const ProductsBatchResultSchema = z.union([
  z.object({ productId: z.string(), ok: z.literal(true), product: ProductDetailSchema }),
  z.object({
    productId: z.string(),
    ok: z.literal(true),
    known: z.literal(true),
    imageId: z.string().nullable(),
    imageStatus: ImageStatusSchema,
  }),
  z.object({ productId: z.string(), ok: z.literal(true), known: z.literal(false) }),
  z.object({ productId: z.string(), ok: z.literal(false), error: ItemErrorSchema }),
])
export type ProductsBatchResult = z.infer<typeof ProductsBatchResultSchema>

export const ProductsBatchResponseSchema = z.object({
  results: z.array(ProductsBatchResultSchema),
})
export type ProductsBatchResponse = z.infer<typeof ProductsBatchResponseSchema>

export const DepotsNearbyResponseSchema = z.object({ depots: z.array(DepotSchema) })
export type DepotsNearbyResponse = z.infer<typeof DepotsNearbyResponseSchema>

export const DiscountScopesResponseSchema = z.object({
  scopes: z.array(
    z.object({
      productId: z.string(),
      depotId: z.string(),
      scope: DiscountScopeSchema,
    }),
  ),
})
export type DiscountScopesResponse = z.infer<typeof DiscountScopesResponseSchema>

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  upstream: z.enum(["ok", "degraded", "down"]),
  /** Cache (Redis) durumu. "degraded": kota doldu ya da erişilemiyor, Kiler cache'siz çalışıyor. */
  cache: z.enum(["ok", "degraded"]).catch("ok").optional(),
  version: z.string(),
})
export type HealthResponse = z.infer<typeof HealthResponseSchema>

// ─── Görsel adresi ───

export const IMAGE_WIDTHS = [64, 128, 256, 512] as const
export type ImageWidth = (typeof IMAGE_WIDTHS)[number]

/** Sepet görsel URL'ini `imageId`'den kendisi kurar. */
export function imageUrl(base: string, imageId: string, width: ImageWidth): string {
  return `${base.replace(/\/+$/, "")}/p/${imageId}/${width}.webp`
}
