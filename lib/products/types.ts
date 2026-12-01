import { BARCODE_RE, PRODUCT_ID_RE } from "@/lib/kiler/schemas"

// Sepet'in ürün modeli. Kiler cevapları `lib/kiler/api.ts`'te bu biçime
// çevrilir: market alanı registry'deki görünen ad, görsel tam adres.

export type MarketPrice = {
  /** Registry'deki görünen ad (ör. "A101", "Şok"). */
  market: string
  price: number
  priceModifiedAt: string | null
  depotName: string | null
  depotCoords?: { lat: number; lng: number } | null
  depotId?: string | null
  /** Kampanyalıysa normal raf fiyatı, değilse null. */
  regularPrice?: number | null
  /** "60,00 ₺/Lt" gibi birim fiyat etiketi (varsa). */
  unitPrice: string | null
  /**
   * Birim fiyatın baz birime (L / kg / adet) çevrilmiş sayısal değeri. Farklı
   * paket boyutlarını adil kıyaslamak için optimizasyonda kullanılır.
   */
  unitPriceValue: number | null
  unitBase: "l" | "kg" | "adet" | null
}

export type ProductHit = {
  /** Kiler'in opak ürün kimliği (ör. "1O9J"). */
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
  /** Fiyata göre artan, market başına tek kayıt. */
  markets: MarketPrice[]
  cachedAt: string
}

/** İstemciden gelen kimlikler bu biçime uymadan Kiler'e gönderilmez. */
export function isProductId(value: unknown): value is string {
  return typeof value === "string" && PRODUCT_ID_RE.test(value)
}

export function isBarcode(value: string): boolean {
  return BARCODE_RE.test(value)
}
