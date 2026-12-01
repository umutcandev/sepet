// Ürün görselleri Kiler'in görsel alan adından statik dosya olarak gelir;
// tarayıcı Kiler API'sine değil bu adrese bağlanır. Gizli değil. Bağımlılıksız
// tutuldu: CSP (proxy) da buradan okur.

export const KILER_IMAGE_BASE = (
  process.env.KILER_IMAGE_BASE || "https://kiler-img.trysepet.com"
).replace(/\/+$/, "")

/**
 * Kayıtlara ve kartlara yazılan genişlik. Arama ızgarasındaki en büyük kart
 * (~250 px, 2x ekran) bunu ister; küçük önizlemeler de aynı dosyayı kullanır.
 */
const IMAGE_WIDTH = 512

const PRODUCT_IMAGE_RE = new RegExp(
  `^${KILER_IMAGE_BASE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/p/[A-Za-z0-9_-]{1,64}/(?:64|128|256|512)\\.webp$`
)

export function productImageUrl(imageId: string): string {
  return `${KILER_IMAGE_BASE}/p/${imageId}/${IMAGE_WIDTH}.webp`
}

/** Kiler ürün görseli mi? Paylaşılan kopyalara yalnız bu adresler girer. */
export function isProductImageUrl(url: unknown): url is string {
  return typeof url === "string" && PRODUCT_IMAGE_RE.test(url)
}
