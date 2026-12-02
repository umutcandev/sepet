import { BARCODE_RE, PRODUCT_ID_RE } from "@/lib/kiler/schemas"

export type MarketPrice = {
  market: string
  price: number
  priceModifiedAt: string | null
  depotName: string | null
  depotCoords?: { lat: number; lng: number } | null
  depotId?: string | null
  regularPrice?: number | null
  unitPrice: string | null
  unitPriceValue: number | null
  unitBase: "l" | "kg" | "adet" | null
}

export type ProductHit = {
  productId: string
  name: string
  brand: string | null
  category: string | null
  imageUrl: string | null
  averagePrice: number | null
  marketCount: number
  minPrice: number | null
  maxPrice: number | null
}

export type ProductDetail = ProductHit & {
  markets: MarketPrice[]
  cachedAt: string
}

export function isProductId(value: unknown): value is string {
  return typeof value === "string" && PRODUCT_ID_RE.test(value)
}

export function isBarcode(value: string): boolean {
  return BARCODE_RE.test(value)
}
