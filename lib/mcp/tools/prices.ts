import "server-only"
import { z } from "zod"

import { searchCandidatePool } from "@/lib/ai/tools"
import { searchAlias } from "@/lib/ai/normalize"
import { getProduct, getProductByBarcode, searchProductDetails } from "@/lib/kiler/api"
import { isBarcode, isProductId } from "@/lib/products/types"
import { MAX_APPROVAL_ITEMS } from "@/lib/assistant/approval-limits"
import { getBasket } from "@/lib/services/baskets"
import { ownedConversationId } from "@/lib/data/conversations"
import { getBasketContext } from "@/lib/services/conversation-records"
import { updateBasketItemSelection } from "@/lib/services/basket-selection"
import {
  compareReceipt,
  listToParsedItems,
  priceShoppingList,
  receiptToParsedItems,
  type ListItem,
  type ReceiptLine,
} from "@/lib/services/pricing"
import { McpToolError } from "../errors"
import { decodeRecordId } from "../ids"
import {
  birimSchema,
  idSchema,
  konumSchema,
  normalizeUnit,
  resolveLocation,
  searchTermFor,
} from "../helpers"
import { recordPricing, recordReceipt } from "../record"
import { defineTool, type McpContext } from "../tool"
import { comparisonView, matchView, productView, summaryView, toOzet } from "../views"

// Araç süresi istemci zaman aşımlarının (Claude 240 sn) altında kalsın.
const TURN_BUDGET_MS = 105_000

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true }
const WRITE_OPEN = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true }

const PRO_NOTE = "Sepet Pro aboneliği gerektirir."

function aiOptions(ctx: McpContext) {
  return { signal: ctx.signal, deadline: Date.now() + TURN_BUDGET_MS }
}

const isServiceFailure = (s: string) => s === "api_error" || s === "api_quota"

function allFailed(statuses: string[]): boolean {
  return statuses.length > 0 && statuses.every(isServiceFailure)
}

function anyFailed(statuses: string[]): boolean {
  return statuses.some(isServiceFailure)
}

function pricingRecord(id: string) {
  const ref = decodeRecordId("f", id)
  if (!ref) {
    throw new McpToolError("bulunamadi", "fiyatlama_id geçersiz. liste_fiyatla yanıtındaki değeri kullan.")
  }
  return ref
}

// ─── urun_ara ───

export const urunAra = defineTool({
  name: "urun_ara",
  title: "Ürün ara",
  description: [
    "Kullanıcının konumuna yakın Türk zincir marketlerinde (BİM, A101, Migros, Şok, CarrefourSA, Tarım Kredi, Hakmar Express) ürün arar ve market fiyatlarını döner.",
    "- Tek bir ürünün fiyatını sormak için kullan; bir listenin toplamı için liste_fiyatla kullan.",
    "- sorgu: genel Türkçe ürün adı, ör. 'beyaz peynir', 'uht süt 1 l'.",
    PRO_NOTE,
  ].join("\n"),
  input: z
    .object({
      sorgu: z.string().trim().min(2).max(100).describe("Aranacak ürün, ör. 'tam yağlı süt'"),
      adet: z.number().int().min(1).max(20).optional().describe("En fazla kaç ürün (varsayılan 10)"),
      konum: konumSchema.optional(),
    })
    .strict(),
  annotations: READ,
  scope: "prices",
  limit: "catalog",
  pro: true,
  run: async (input, ctx) => {
    const loc = await resolveLocation(ctx.svc.userId, input.konum)
    const adet = input.adet ?? 10
    const { details } = await searchProductDetails(input.sorgu, loc, { pageSize: Math.max(adet, 10) })
    const urunler = details
      .filter((d) => d.markets.length > 0)
      .slice(0, adet)
      .map((d) => productView(d, 5))
    const cheapest = urunler.reduce<(typeof urunler)[number] | undefined>(
      (best, u) =>
        u.en_dusuk_fiyat != null && (best?.en_dusuk_fiyat == null || u.en_dusuk_fiyat < best.en_dusuk_fiyat)
          ? u
          : best,
      undefined,
    )
    return {
      data: { sorgu: input.sorgu, urunler, sonuc_sayisi: urunler.length },
      text:
        urunler.length === 0
          ? `"${input.sorgu}" için yakındaki marketlerde ürün bulunamadı.`
          : `"${input.sorgu}" için ${urunler.length} ürün bulundu.${cheapest ? ` En ucuz: ${cheapest.ad} (${cheapest.marketler[0]?.market ?? "?"}, ${cheapest.en_dusuk_fiyat} TL).` : ""}`,
    }
  },
})

// ─── urun_getir ───

export const urunGetir = defineTool({
  name: "urun_getir",
  title: "Ürün detayı",
  description: [
    "Tek bir ürünün tüm marketlerdeki güncel fiyatlarını döner. urun_id ya da barkod ver (ikisinden biri).",
    PRO_NOTE,
  ].join("\n"),
  input: z
    .object({
      urun_id: z.string().max(32).optional().describe("urun_ara ya da liste_fiyatla yanıtındaki urun_id"),
      barkod: z.string().max(14).optional().describe("EAN/UPC barkod, ör. 8690000000000"),
      konum: konumSchema.optional(),
    })
    .strict(),
  annotations: READ,
  scope: "prices",
  limit: "catalog",
  pro: true,
  run: async (input, ctx) => {
    if (!input.urun_id === !input.barkod) {
      throw new McpToolError("gecersiz_girdi", "urun_id ya da barkod alanlarından yalnız birini ver.")
    }
    const loc = await resolveLocation(ctx.svc.userId, input.konum)
    let product = null
    if (input.urun_id) {
      if (!isProductId(input.urun_id)) throw new McpToolError("gecersiz_girdi", "urun_id biçimi geçersiz.")
      product = await getProduct(input.urun_id, loc)
    } else if (input.barkod) {
      if (!isBarcode(input.barkod)) throw new McpToolError("gecersiz_girdi", "Barkod 8-14 haneli olmalı.")
      product = await getProductByBarcode(input.barkod, loc)
    }
    if (!product) throw new McpToolError("bulunamadi", "Ürün bulunamadı.")
    const view = productView(product, 10)
    return {
      data: { urun: view },
      text: `${view.ad}: ${view.marketler.length} markette, en düşük ${view.en_dusuk_fiyat} TL.`,
    }
  },
})

// ─── liste_fiyatla ───

const kalemSchema = z
  .object({
    ad: z.string().trim().min(1).max(200).describe("Kullanıcının yazdığı ürün adı, ör. '500 g beyaz peynir'"),
    miktar: z.number().positive().max(1000),
    birim: birimSchema,
    arama_terimi: z
      .string()
      .max(100)
      .optional()
      .describe("Marka, boyut ve miktar içermeyen genel Türkçe ad, ör. 'beyaz peynir'"),
    not: z.string().max(200).optional().describe("Aramaya girmeyen tercih, ör. 'cam şişe olsun'"),
  })
  .strict()

export const listeFiyatla = defineTool({
  name: "liste_fiyatla",
  title: "Alışveriş listesini fiyatla",
  description: [
    "Listedeki ürünlerin kullanıcının yakınındaki Türk zincir marketlerdeki güncel fiyatlarını bulur; en ucuz tek marketi ve en iyi iki market kombinasyonunu döner.",
    "- Kullanıcı listeyi onayladıktan sonra çağır. Metin, fiş ya da yemek fotoğrafındaki kalemleri sen çıkar.",
    "- arama_terimi: marka, boyut ve miktar içermeyen genel Türkçe ürün adı. Örnekler: 'beyaz peynir', 'uht süt', 'domates'.",
    "- Kayıtlı bir sepeti bugünün fiyatıyla yeniden fiyatlamak için kalemler yerine sepet_id ver.",
    "- Tek bir kalemin ürününü değiştirmek için listeyi yeniden fiyatlama; kalem_urununu_degistir kullan.",
    "- Sonuç Sepet sohbet geçmişine kaydedilir; web_adresi ile haritalı görünüm açılır.",
    `${PRO_NOTE} Aylık fiyat sorgusu hakkından düşer; 15 dakika içinde aynı istek tekrar sayılmaz.`,
  ].join("\n"),
  input: z
    .object({
      kalemler: z.array(kalemSchema).min(1).max(MAX_APPROVAL_ITEMS).optional(),
      sepet_id: idSchema.optional().describe("kalemler yerine: kayıtlı sepeti yeniden fiyatla"),
      konum: konumSchema.optional(),
      sohbet_id: idSchema.optional().describe("Sonucu var olan bir Sepet sohbetine eklemek için"),
      ayrinti: z.enum(["ozet", "tam"]).optional().describe("tam: market fiyatları ve kalem dağılımı da gelir"),
    })
    .strict(),
  annotations: WRITE_OPEN,
  scope: "prices",
  limit: "metered",
  pro: true,
  metered: true,
  idemInput: ({ ayrinti: _a, kalemler, ...rest }) => ({
    ...rest,
    kalemler: kalemler?.map((k) => ({
      ad: k.ad.toLocaleLowerCase("tr"),
      miktar: k.miktar,
      birim: normalizeUnit(k.birim),
      arama_terimi: searchTermFor(k.ad, k.arama_terimi),
      not: k.not?.trim() || null,
    })),
  }),
  present: (data, input) => (input.ayrinti === "tam" ? data : toOzet(data)),
  run: async (input, ctx) => {
    if (!input.kalemler === !input.sepet_id) {
      throw new McpToolError("gecersiz_girdi", "kalemler ya da sepet_id alanlarından yalnız birini ver.")
    }
    // prices izni kullanıcı verisine erişim vermez; rızada kapatılan izin burada da geçerli.
    if (input.sepet_id && !ctx.access.scopes.includes("data.read")) {
      throw new McpToolError("gecersiz_girdi", "Bu bağlantının kayıtlı sepetleri okuma izni yok; listeyi kalemler olarak ver.")
    }
    if (input.sohbet_id && !ctx.access.scopes.includes("data.write")) {
      throw new McpToolError("gecersiz_girdi", "Bu bağlantının sohbetlere yazma izni yok; sohbet_id vermeden çağır.")
    }
    let items: ListItem[]
    if (input.sepet_id) {
      const basket = await getBasket(ctx.svc, input.sepet_id)
      if (!basket) throw new McpToolError("bulunamadi", "Sepet bulunamadı.")
      items = basket.items.map((it) => ({
        rawName: it.rawName,
        searchQuery: it.searchQuery,
        quantity: Number(it.quantity),
        unit: normalizeUnit(it.unit),
      }))
      if (items.length === 0) throw new McpToolError("gecersiz_girdi", "Bu sepette kalem yok.")
    } else {
      items = input.kalemler!.map((k) => ({
        rawName: k.ad,
        searchQuery: searchTermFor(k.ad, k.arama_terimi),
        quantity: k.miktar,
        unit: normalizeUnit(k.birim),
        note: k.not?.trim() || null,
      }))
    }

    // Ucuz ön koşullar LLM eşleştirmesinden önce: aksi halde hata iadesiyle kota atlatılır.
    if (input.sohbet_id && !(await ownedConversationId(input.sohbet_id, ctx.svc.userId))) {
      throw new McpToolError("bulunamadi", "Bu sohbet bulunamadı.")
    }
    const loc = await resolveLocation(ctx.svc.userId, input.konum)
    const parsedItems = listToParsedItems(items)
    const result = await priceShoppingList(ctx.svc, parsedItems, { loc, ai: aiOptions(ctx) })
    if (!result || allFailed(result.matches.map((m) => m.lookupStatus))) {
      throw new McpToolError(
        "servis_kullanilamiyor",
        "Fiyat servisine şu an ulaşılamıyor. Kullanıcıya birkaç dakika sonra tekrar denemesini söyle.",
      )
    }

    const rec = await recordPricing(ctx.svc, ctx.access.grantId, {
      conversationId: input.sohbet_id,
      items: items.map(({ note: _n, ...rest }) => rest),
      parsedItems,
      matches: result.matches,
      summary: result.summary,
      text: result.text,
    })

    // Hep tam üretilir; ozet, present ile kırpılır.
    const kalemler = result.matches.map((m, i) => matchView(m, i, "tam"))
    const eslesmeyen = kalemler.filter((k) => k.durum !== "eslesti")
    return {
      data: {
        fiyatlama_id: rec.recordId,
        sohbet_id: rec.conversationId,
        web_adresi: rec.url,
        ...summaryView(result.summary, "tam"),
        kalemler,
        eslesmeyenler: eslesmeyen.map((k) => ({ sira: k.sira, ad: k.ad, oneri: k.oneri ?? null })),
        fiyat_zamani: new Date().toISOString(),
      },
      text: `${result.text}\n\nAyrıntılı görünüm: ${rec.url}`,
      noCache: anyFailed(result.matches.map((m) => m.lookupStatus)),
    }
  },
})

// ─── kalem_alternatifleri ───

export const kalemAlternatifleri = defineTool({
  name: "kalem_alternatifleri",
  title: "Kalem için alternatif ürünler",
  description: [
    "liste_fiyatla sonucundaki bir kalem için yakındaki marketlerde alternatif ürünleri listeler. Kullanıcıya seçenek sunmak için kullan; seçilenleri kalem_urununu_degistir ile uygula.",
    PRO_NOTE,
  ].join("\n"),
  input: z
    .object({
      fiyatlama_id: z.string().max(256),
      kalem_sirasi: z.number().int().min(1).max(MAX_APPROVAL_ITEMS).describe("Yanıttaki sira değeri (1'den başlar)"),
      adet: z.number().int().min(1).max(20).optional(),
      konum: konumSchema.optional(),
    })
    .strict(),
  annotations: READ,
  scope: "prices",
  limit: "catalog",
  pro: true,
  run: async (input, ctx) => {
    const ref = pricingRecord(input.fiyatlama_id)
    const basket = await getBasketContext(ctx.svc, ref.conversationId, ref.toolCallId)
    if (!basket) throw new McpToolError("bulunamadi", "Bu fiyatlama bulunamadı.")
    const match = basket.matches[input.kalem_sirasi - 1]
    if (!match) throw new McpToolError("gecersiz_girdi", "Bu sırada kalem yok.")
    const loc = await resolveLocation(ctx.svc.userId, input.konum)
    const query = match.selection?.poolQuery ?? searchAlias(match.searchQuery) ?? match.searchQuery
    const { hits } = await searchCandidatePool(query, loc)
    const current = new Set(match.selection?.userAcceptedProductIds ?? match.selection?.aiAcceptedProductIds ?? [])
    // Kiler'in alaka sırası korunur: fiyata göre sıralamak "yumurta"da çikolata yumurtayı başa alır.
    const alternatifler = hits
      .slice(0, input.adet ?? 10)
      .map((h) => ({ ...productView(h, 3), secili: current.has(h.productId) || undefined }))
    return {
      data: { kalem: { sira: input.kalem_sirasi, ad: match.rawName }, alternatifler },
      text: `${match.rawName} için ${alternatifler.length} alternatif bulundu.`,
    }
  },
})

// ─── kalem_urununu_degistir ───

export const kalemUrununuDegistir = defineTool({
  name: "kalem_urununu_degistir",
  title: "Kalemin ürününü değiştir",
  description: [
    "liste_fiyatla sonucundaki bir kalemin hangi ürün(ler)le karşılanacağını değiştirir ve en ucuz market planını yeniden hesaplar. Aylık sorgu hakkından düşmez.",
    "- urun_idleri: kalem_alternatifleri ya da urun_ara yanıtındaki urun_id değerleri. Birden fazla verirsen her markette en ucuzu seçilir.",
    PRO_NOTE,
  ].join("\n"),
  input: z
    .object({
      fiyatlama_id: z.string().max(256),
      kalem_sirasi: z.number().int().min(1).max(MAX_APPROVAL_ITEMS),
      urun_idleri: z.array(z.string().max(32)).min(1).max(5),
      konum: konumSchema.optional(),
    })
    .strict(),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  scope: "prices",
  limit: "write",
  pro: true,
  run: async (input, ctx) => {
    const ref = pricingRecord(input.fiyatlama_id)
    const loc = await resolveLocation(ctx.svc.userId, input.konum)
    const res = await updateBasketItemSelection(
      ctx.svc,
      loc,
      {
        conversationId: ref.conversationId,
        toolCallId: ref.toolCallId,
        itemIndex: input.kalem_sirasi - 1,
        productIds: input.urun_idleri,
      },
      { updateSavedBasket: ctx.access.scopes.includes("data.write") },
    )
    if (!res.ok) {
      const map = {
        invalid: ["gecersiz_girdi", "Girdi geçersiz; kalem sırasını ve urun_idleri'ni kontrol et."],
        not_found: ["bulunamadi", "Bu fiyatlama bulunamadı."],
        no_products: ["bulunamadi", "Verilen ürünler yakındaki marketlerde bulunamadı."],
        rate_limited: ["hiz_limiti", "Çok sık istek. Biraz sonra tekrar dene."],
        failed: ["servis_kullanilamiyor", "Güncelleme şu an yapılamadı."],
      } as const
      const [code, msg] = map[res.error]
      throw new McpToolError(code, msg)
    }
    return {
      data: {
        fiyatlama_id: input.fiyatlama_id,
        kalem: matchView(res.matches[input.kalem_sirasi - 1], input.kalem_sirasi - 1, "tam"),
        ...summaryView(res.summary, "ozet"),
        kayitli_sepet_guncellendi: res.savedBasketId !== null,
      },
      text: res.text,
    }
  },
})

// ─── fis_karsilastir ───

const fisKalemSchema = z
  .object({
    ad: z.string().trim().min(1).max(200).describe("Fişte yazan ham ad, ör. 'SÜTAŞ SÜT 1L'"),
    miktar: z.number().positive().max(1000).describe("Adet"),
    birim: birimSchema,
    birim_fiyat: z.number().min(0).max(100_000).optional(),
    satir_toplami: z.number().min(0).max(1_000_000).optional(),
    arama_terimi: z.string().max(100).optional().describe("Genel Türkçe ürün adı, ör. 'süt'"),
  })
  .strict()

export const fisKarsilastir = defineTool({
  name: "fis_karsilastir",
  title: "Fişi bugünün fiyatlarıyla karşılaştır",
  description: [
    "Market fişindeki ürünleri kullanıcının yakınındaki marketlerin bugünkü fiyatlarıyla karşılaştırır ve tasarruf fırsatını döner.",
    "- Fiş fotoğrafını sen oku. Her ürün satırını ayrı kalem yaz; KDV, indirim, ara toplam, poşet ve ödeme satırlarını atla.",
    "- ad: fişte yazan ham ad. arama_terimi: genel Türkçe ad ('süt', 'beyaz peynir').",
    "- Sonuç Sepet geçmişine kaydedilir; fis_kaydet ile Fişlerim'e eklenebilir.",
    `${PRO_NOTE} Aylık fiyat sorgusu hakkından düşer.`,
  ].join("\n"),
  input: z
    .object({
      market_adi: z.string().trim().min(1).max(80),
      alis_tarihi: z.string().max(32).optional().describe("YYYY-AA-GG"),
      toplam_tutar: z.number().min(0).max(1_000_000).optional().describe("Fişin basılı genel toplamı"),
      kalemler: z.array(fisKalemSchema).min(1).max(MAX_APPROVAL_ITEMS),
      konum: konumSchema.optional(),
    })
    .strict(),
  annotations: WRITE_OPEN,
  scope: "prices",
  limit: "metered",
  pro: true,
  metered: true,
  run: async (input, ctx) => {
    // Fişlerdeki GG.AA.YYYY biçimi de kabul edilir; okunamazsa bayatlık kontrolü yapılamaz.
    const dmy = input.alis_tarihi?.trim().match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/)
    const iso = dmy ? `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}` : input.alis_tarihi
    const date = iso ? new Date(iso) : null
    const purchaseDate =
      date && Number.isFinite(date.getTime()) && date.getTime() <= Date.now() + 86_400_000
        ? date.toISOString()
        : null
    const lines: ReceiptLine[] = input.kalemler.map((k) => ({
      rawName: k.ad,
      searchQuery: searchTermFor(k.ad, k.arama_terimi),
      quantity: k.miktar,
      unit: normalizeUnit(k.birim),
      unitPrice: k.birim_fiyat ?? (k.satir_toplami != null ? k.satir_toplami / k.miktar : null),
      totalPrice: k.satir_toplami ?? (k.birim_fiyat != null ? k.birim_fiyat * k.miktar : null),
    }))

    // OCR tutarlılığı: kalem toplamı basılı toplamdan %5'ten fazla saparsa uyar.
    const uyarilar: string[] = []
    const lineSum = lines.reduce((s, l) => s + (l.totalPrice ?? 0), 0)
    if (input.toplam_tutar && lineSum > 0) {
      const diff = Math.abs(lineSum - input.toplam_tutar) / input.toplam_tutar
      if (diff > 0.05) {
        uyarilar.push("Fiş toplamı ile kalemler uyuşmuyor, okunamayan satır olabilir.")
      }
    }
    if (input.alis_tarihi && !purchaseDate) {
      uyarilar.push("Alış tarihi okunamadı; fişin eski olup olmadığı kontrol edilemedi.")
    }

    const loc = await resolveLocation(ctx.svc.userId, input.konum)
    const parsedItems = receiptToParsedItems(lines)
    const result = await compareReceipt(
      ctx.svc,
      { items: lines, purchaseDate },
      parsedItems,
      { loc, ai: aiOptions(ctx) },
    )
    if (!result || allFailed(result.matches.map((m) => m.lookupStatus))) {
      throw new McpToolError(
        "servis_kullanilamiyor",
        "Fiyat servisine şu an ulaşılamıyor. Kullanıcıya birkaç dakika sonra tekrar denemesini söyle.",
      )
    }

    const rec = await recordReceipt(ctx.svc, ctx.access.grantId, {
      receipt: {
        marketName: input.market_adi,
        purchaseDate,
        totalAmount: input.toplam_tutar ?? null,
        items: lines,
      },
      parsedItems,
      matches: result.matches,
      summary: result.summary,
      comparison: result.comparison,
      text: result.text,
    })

    return {
      data: {
        karsilastirma_id: rec.recordId,
        sohbet_id: rec.conversationId,
        web_adresi: rec.url,
        market: input.market_adi,
        ...comparisonView(result.comparison),
        ...summaryView(result.summary, "ozet"),
        uyarilar,
      },
      text: [result.text, ...uyarilar, `Ayrıntılı görünüm: ${rec.url}`].join("\n\n"),
      noCache: anyFailed(result.matches.map((m) => m.lookupStatus)),
    }
  },
})

export const PRICE_TOOLS = [
  urunAra,
  urunGetir,
  listeFiyatla,
  kalemAlternatifleri,
  kalemUrununuDegistir,
  fisKarsilastir,
]

