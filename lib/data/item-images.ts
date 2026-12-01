import "server-only"

import { after } from "next/server"
import { eq, inArray } from "drizzle-orm"

import { db, basketItems, receiptItems } from "@/lib/db"
import { getProductImages, getProducts } from "@/lib/kiler/api"
import { isProductId } from "@/lib/products/types"
import { productLimiter } from "@/lib/security/rate-limit"
import { getUserLocationContext } from "@/lib/auth/location"

/**
 * Kayıt sayfalarındaki kalem görsellerini tamamlar.
 *
 * `matchedImageUrl` sütunu sepet/fiş kalemlerine sonradan eklendi; ondan önce
 * kaydedilmiş HER kalemde NULL. Kayıt sayfaları da yalnız bu sütunu okuduğu
 * için eski kayıtların tamamı kalıcı olarak boş yer-tutucu gösteriyordu — veri
 * kaybı değil, hiç yazılmamış bir alan. Yeni kayıtların düzgün olması eski
 * kayıtları düzeltmez; geçmiş, kullanıcının açtığı asıl sayfa.
 *
 * Satırda `matchedProductId` duruyor: görsel canlı üründen çözülebilir. Çözülen
 * değer satıra geri yazılır, yani maliyet kalem başına yalnız bir kez ödenir ve
 * ileride başka bir sebeple boş kalan satırlar da kendiliğinden onarılır.
 */

/**
 * "Baktım, ürünün görseli yok" işareti. NULL bırakılsaydı sonuçsuz sorgu her
 * sayfa açılışında tekrarlanırdı. Okuyan taraf boş string'i görselsiz sayar.
 */
const NO_IMAGE = ""

/**
 * Tek render'da çözülecek en fazla ürün. Tavan, çok kalemli tek bir kaydın
 * sayfa açılışını uzatmasını engeller — kalanlar sonraki açılışta tamamlanır.
 */
const MAX_LOOKUPS = 12

/**
 * Bu iş için Kiler'e verilen toplam süre (ms). Kiler bütçesini deadline − 1 sn
 * alır; canlı detay için en az bu kadar süre kalmalı.
 */
const LOOKUP_BUDGET_MS = 3_000
const MIN_DETAIL_BUDGET_MS = 2_000

type ImageFillable = {
  id: string
  matchedProductId: string | null
  matchedImageUrl: string | null
}

type Target = "basket" | "receipt"

/**
 * Görseli eksik kalemleri `matchedProductId` üzerinden tamamlar ve sonucu
 * satırlara geri yazar. Sorgu/DB hatası sayfayı düşürmez: elde ne varsa onunla
 * render edilir.
 */
export async function withResolvedItemImages<T extends ImageFillable>(
  items: T[],
  target: Target,
  userId: string,
): Promise<T[]> {
  const pending = items.filter(
    (it) => it.matchedProductId && it.matchedImageUrl == null,
  )
  if (pending.length === 0) return items

  // Kimlik istemciden kaydedilmiş olabilir (saveBasket/saveReceipt eski
  // kayıtları): biçime uymayan kimlik Kiler'e gönderilmez, satır kalıcı
  // olarak "görseli yok" işaretlenir ki her açılışta yeniden aday olmasın.
  const resolved = new Map<string, string>()
  for (const it of pending) {
    const id = it.matchedProductId as string
    if (!isProductId(id)) resolved.set(id, NO_IMAGE)
  }

  // Aynı ürün birden çok kalemde geçebilir → ürün başına tek sorgu.
  const productIds = [
    ...new Set(pending.map((it) => it.matchedProductId as string)),
  ]
    .filter(isProductId)
    .slice(0, MAX_LOOKUPS)

  // Ürün aramalarıyla aynı kullanıcı bütçesi (/api/products, ürün
  // değiştirme): sayfa yenilemek limitsiz Kiler isteği üretemesin. Bütçe
  // bitince kalemler sonraki açılışa kalır.
  if (
    productIds.length > 0 &&
    (await productLimiter.limit(`user:${userId}`)).success
  ) {
    const started = Date.now()
    try {
      // Önce Kiler'in kalıcı görsel eşlemesi: konumsuz ve hızlı. Ürün
      // bulunamadıysa da NO_IMAGE yazılır: eşleşen ürün katalogdan düşmüş
      // demektir, tekrar sormanın karşılığı yok.
      const images = await getProductImages(productIds, {
        timeoutMs: LOOKUP_BUDGET_MS,
      })
      for (const [id, url] of images) resolved.set(id, url ?? NO_IMAGE)

      // Kiler'in henüz tanımadığı ürünler canlı detaydan, kalan süreyle.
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
      // Kota/ağ hatası kalıcı bir "görseli yok" işareti bırakmamalı —
      // çözülemeyen satır NULL kalır, sonraki açılışta yeniden denenir.
      console.error("[item-images] lookup failed", err)
    }
  }
  if (resolved.size === 0) return items

  // Geri yazma sayfanın render'ını bekletmez; kullanıcı görseli bu istekte
  // zaten görür, UPDATE yalnız bir sonraki açılışın maliyetini düşürür.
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

  // Aynı görsele düşen satırlar tek UPDATE'te toplanır.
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
