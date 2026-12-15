import "server-only"
import { z } from "zod"

import { OptimizationSummarySchema } from "@/lib/ai/schemas"
import { priceFreshness } from "@/lib/price-freshness"
import { sharePath, type ShareKind } from "@/lib/share/paths"
import {
  deleteConversations,
  getConversation,
  listConversationsPaginated,
  renameConversation,
  searchConversations,
  setConversationStarred,
} from "@/lib/services/conversations"
import {
  deleteBaskets,
  getBasket,
  listBasketsPaginated,
  searchBaskets,
} from "@/lib/services/baskets"
import {
  deleteReceipts,
  getReceipt,
  listReceiptsPaginated,
  searchReceipts,
} from "@/lib/services/receipts"
import {
  saveBasketFromConversation,
  saveReceiptFromConversation,
} from "@/lib/services/conversation-records"
import {
  listSharedLinks,
  shareConversation,
  shareRecord,
  unshareConversation,
  unshareRecord,
  unshareSharedLinks,
} from "@/lib/services/shares"
import { confirmStep } from "../confirm"
import { McpToolError } from "../errors"
import { decodeRecordId, encodeRecordId } from "../ids"
import { decodeCursor, encodeCursor, idSchema, round2, sayfaSchema, webUrl } from "../helpers"
import { defineTool } from "../tool"
import { summaryView } from "../views"

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false }

const PAGE = 20
const TWO_STEP =
  "İki aşamalıdır: önce onay_kodu olmadan çağır, dönen listeyi kullanıcıya göster, açık onay alınca aynı kimliklerle onay_kodu ile tekrar çağır."

const siralamaSchema = z.enum(["yeni", "eski", "ad_artan", "ad_azalan"]).optional()
const onaySchema = z.string().max(64).optional()
const idsSchema = z.array(idSchema).min(1).max(50)

const SORT = { yeni: "date_desc", eski: "date_asc", ad_artan: "name_asc", ad_azalan: "name_desc" } as const
const RECEIPT_SORT = { yeni: "date_desc", eski: "date_asc", ad_artan: "market_asc", ad_azalan: "market_desc" } as const

function page<T>(rows: T[], offset: number) {
  const slice = rows.slice(offset, offset + PAGE)
  return {
    items: slice,
    next: offset + PAGE < rows.length ? encodeCursor(offset + PAGE) : null,
  }
}

function storageLimit(kind: "sepet" | "fiş"): McpToolError {
  return new McpToolError(
    "kayit_limiti_doldu",
    `Kayıtlı ${kind} limiti doldu. Kullanıcıya eski bir ${kind} kaydını silmesini ya da Sepet Pro'yu öner.`,
  )
}

// ─── Sohbetler ───

export const sohbetleriListele = defineTool({
  name: "sohbetleri_listele",
  title: "Sohbetler",
  description:
    "Kullanıcının Sepet sohbetlerini listeler (sayfa başına 20). arama başlık ve mesaj içinde arar. kaynak: mcp, yapay zekâ uygulamalarından (MCP) gelenler.",
  input: z
    .object({
      arama: z.string().max(100).optional(),
      yildizli: z.boolean().optional(),
      kaynak: z.enum(["web", "mcp"]).optional(),
      siralama: siralamaSchema,
      sayfa: sayfaSchema,
    })
    .strict(),
  annotations: READ,
  scope: "data.read",
  limit: "read",
  run: async (input, ctx) => {
    const sort = SORT[input.siralama ?? "yeni"]
    const filter = { starred: input.yildizli, source: input.kaynak }
    const offset = decodeCursor(input.sayfa)
    let rows
    let next: string | null
    if (input.arama?.trim()) {
      const all = await searchConversations(ctx.svc, input.arama, sort, filter)
      const p = page(all, offset)
      rows = p.items
      next = p.next
    } else {
      const res = await listConversationsPaginated(ctx.svc, { offset, sort, pageSize: PAGE, filter })
      rows = res.items
      next = res.hasMore ? encodeCursor(offset + PAGE) : null
    }
    const sohbetler = rows.map((r) => ({
      sohbet_id: r.id,
      baslik: r.title,
      guncellenme: r.updatedAt.toISOString(),
      yildizli: r.starred,
      kaynak: r.source,
      uygulama: r.clientName ?? undefined,
    }))
    return {
      data: { sohbetler, sonraki_sayfa: next },
      text: sohbetler.length === 0 ? "Sohbet bulunamadı." : `${sohbetler.length} sohbet listelendi.`,
    }
  },
})

type Part = { type: string; text?: string; toolCallId?: string; state?: string; output?: unknown }

function compressParts(conversationId: string, parts: Part[]) {
  const metin: string[] = []
  const kartlar: Record<string, unknown>[] = []
  for (const p of parts) {
    if (p.type === "text" && p.text?.trim()) metin.push(p.text.trim())
    if (p.state !== "output-available" || !p.toolCallId) continue
    if (p.type === "tool-basketContext") {
      const s = OptimizationSummarySchema.safeParse((p.output as { summary?: unknown })?.summary)
      kartlar.push({
        tur: "sepet_ozeti",
        fiyatlama_id: encodeRecordId("f", conversationId, p.toolCallId),
        ...(s.success ? summaryView(s.data, "ozet") : {}),
      })
    } else if (p.type === "tool-receiptComparison") {
      const out = p.output as { comparison?: { totalSavingsTL?: number }; receiptContext?: { marketName?: string } }
      kartlar.push({
        tur: "fis_karsilastirma",
        karsilastirma_id: encodeRecordId("k", conversationId, p.toolCallId),
        market: out?.receiptContext?.marketName ?? null,
        tasarruf_tl: round2(out?.comparison?.totalSavingsTL ?? null),
      })
    } else if (p.type === "tool-parseShoppingList") {
      const items = (p.output as { items?: Array<{ name?: string }> })?.items ?? []
      kartlar.push({ tur: "liste_taslagi", kalemler: items.map((i) => i.name).filter(Boolean) })
    }
  }
  return { metin: metin.join("\n\n").slice(0, 4000), kartlar }
}

export const sohbetGetir = defineTool({
  name: "sohbet_getir",
  title: "Sohbet",
  description:
    "Bir Sepet sohbetinin mesajlarını sıkıştırılmış olarak döner: metinler ve sepet/fiş kartlarının özeti (sayfa başına 20 mesaj). Kartlardaki fiyatlama_id ile sepet_kaydet ya da kalem_urununu_degistir kullanılabilir.",
  input: z.object({ sohbet_id: idSchema, sayfa: sayfaSchema }).strict(),
  annotations: READ,
  scope: "data.read",
  limit: "read",
  run: async (input, ctx) => {
    const conv = await getConversation(ctx.svc, input.sohbet_id)
    if (!conv) throw new McpToolError("bulunamadi", "Sohbet bulunamadı.")
    const offset = decodeCursor(input.sayfa)
    const p = page(conv.messages, offset)
    const mesajlar = p.items.map((m) => ({
      rol: m.role === "user" ? "kullanici" : "asistan",
      zaman: m.createdAt,
      ...compressParts(conv.id, m.parts as Part[]),
    }))
    return {
      data: {
        sohbet_id: conv.id,
        baslik: conv.title,
        web_adresi: webUrl(`/asistan/${conv.id}`),
        mesaj_sayisi: conv.messages.length,
        mesajlar,
        sonraki_sayfa: p.next,
      },
      text: `"${conv.title}" sohbeti, ${conv.messages.length} mesaj.`,
    }
  },
})

export const sohbetGuncelle = defineTool({
  name: "sohbet_guncelle",
  title: "Sohbeti güncelle",
  description: "Bir sohbetin başlığını değiştirir ya da yıldızlar/yıldızını kaldırır.",
  input: z
    .object({
      sohbet_id: idSchema,
      baslik: z.string().trim().min(1).max(100).optional(),
      yildizli: z.boolean().optional(),
    })
    .strict(),
  annotations: WRITE,
  scope: "data.write",
  limit: "write",
  run: async (input, ctx) => {
    if (input.baslik === undefined && input.yildizli === undefined) {
      throw new McpToolError("gecersiz_girdi", "baslik ya da yildizli alanlarından en az birini ver.")
    }
    let found = true
    if (input.baslik !== undefined) found = await renameConversation(ctx.svc, input.sohbet_id, input.baslik)
    if (found && input.yildizli !== undefined) {
      found = await setConversationStarred(ctx.svc, input.sohbet_id, input.yildizli)
    }
    if (!found) throw new McpToolError("bulunamadi", "Sohbet bulunamadı.")
    return { data: { guncellendi: true }, text: "Sohbet güncellendi." }
  },
})

export const sohbetleriSil = defineTool({
  name: "sohbetleri_sil",
  title: "Sohbetleri sil",
  description: `Sohbetleri kalıcı olarak siler (en fazla 50). Kaydedilmiş sepet ve fişler korunur. ${TWO_STEP}`,
  input: z.object({ sohbet_idleri: idsSchema, onay_kodu: onaySchema }).strict(),
  annotations: DESTRUCTIVE,
  scope: "data.write",
  limit: "write",
  run: async (input, ctx) => {
    const ids = [...new Set(input.sohbet_idleri)]
    const titles = await Promise.all(ids.map((id) => getConversation(ctx.svc, id)))
    const owned = titles.flatMap((c) => (c ? [{ id: c.id, ad: c.title }] : []))
    if (owned.length === 0) throw new McpToolError("bulunamadi", "Sohbet bulunamadı.")
    const preview = await confirmStep(ctx, "sohbetleri_sil", owned.map((o) => o.id), input.onay_kodu, {
      action: `Silinecek ${owned.length} sohbet`,
      items: owned,
    })
    if (preview) return preview
    const { deleted } = await deleteConversations(ctx.svc, owned.map((o) => o.id))
    return { data: { silinen: deleted }, text: `${deleted} sohbet silindi.` }
  },
})

// ─── Sepetler ───

export const sepetleriListele = defineTool({
  name: "sepetleri_listele",
  title: "Sepetler",
  description: "Kullanıcının kaydettiği sepetleri listeler (sayfa başına 20). Fiyatlar kayıt anındakidir.",
  input: z.object({ arama: z.string().max(100).optional(), siralama: siralamaSchema, sayfa: sayfaSchema }).strict(),
  annotations: READ,
  scope: "data.read",
  limit: "read",
  run: async (input, ctx) => {
    const sort = SORT[input.siralama ?? "yeni"]
    const offset = decodeCursor(input.sayfa)
    let rows
    let next: string | null
    if (input.arama?.trim()) {
      const p = page(await searchBaskets(ctx.svc, input.arama, sort), offset)
      rows = p.items
      next = p.next
    } else {
      const res = await listBasketsPaginated(ctx.svc, { offset, sort, pageSize: PAGE })
      rows = res.items
      next = res.hasMore ? encodeCursor(offset + PAGE) : null
    }
    const sepetler = rows.map((r) => ({
      sepet_id: r.id,
      ad: r.name,
      kayit_tarihi: r.createdAt.toISOString(),
      en_ucuz_market: r.bestSingleMarket,
      en_ucuz_toplam: r.bestSingleTotal ? Number(r.bestSingleTotal) : null,
      iki_market_tasarrufu: r.twoMarketSavingsTL ? Number(r.twoMarketSavingsTL) : null,
      fiyat_yasi: priceFreshness(r.createdAt)?.ageLabel ?? null,
    }))
    return {
      data: { sepetler, sonraki_sayfa: next },
      text: sepetler.length === 0 ? "Kayıtlı sepet yok." : `${sepetler.length} sepet listelendi.`,
    }
  },
})

export const sepetGetir = defineTool({
  name: "sepet_getir",
  title: "Sepet",
  description:
    "Kayıtlı bir sepetin kalemlerini ve kayıt anındaki market planını döner. Fiyatlar eskiyse liste_fiyatla aracına sepet_id vererek bugünün fiyatıyla yeniden fiyatla.",
  input: z.object({ sepet_id: idSchema }).strict(),
  annotations: READ,
  scope: "data.read",
  limit: "read",
  run: async (input, ctx) => {
    const detail = await getBasket(ctx.svc, input.sepet_id)
    if (!detail) throw new McpToolError("bulunamadi", "Sepet bulunamadı.")
    const b = detail.basket
    const summary = OptimizationSummarySchema.safeParse(b.summaryJson)
    const fresh = priceFreshness(b.createdAt)
    return {
      data: {
        sepet_id: b.id,
        ad: b.name,
        kayit_tarihi: b.createdAt.toISOString(),
        fiyat_yasi: fresh?.ageLabel ?? null,
        fiyatlar_eski: fresh?.isStale ?? false,
        kalemler: detail.items.map((it, i) => ({
          sira: i + 1,
          ad: it.rawName,
          miktar: Number(it.quantity),
          birim: it.unit,
          eslesen_urun: it.matchedName,
          marka: it.matchedBrand,
        })),
        ...(summary.success ? summaryView(summary.data, "ozet") : {}),
        web_adresi: webUrl(`/sepetlerim/${b.id}`),
      },
      text: `"${b.name}" sepeti, ${detail.items.length} kalem, fiyatlar ${fresh?.ageLabel ?? "bilinmeyen tarihte"} kaydedildi.${fresh?.isStale ? " Fiyatlar eski; liste_fiyatla ile sepet_id vererek yeniden fiyatlanabilir." : ""}`,
    }
  },
})

export const sepetKaydet = defineTool({
  name: "sepet_kaydet",
  title: "Sepeti kaydet",
  description: "liste_fiyatla sonucunu Sepetlerim'e kaydeder. Aynı sonuç ikinci kez kaydedilmez.",
  input: z
    .object({ fiyatlama_id: z.string().max(256), ad: z.string().trim().max(100).optional() })
    .strict(),
  annotations: WRITE,
  scope: "data.write",
  limit: "write",
  run: async (input, ctx) => {
    const ref = decodeRecordId("f", input.fiyatlama_id)
    if (!ref) throw new McpToolError("bulunamadi", "fiyatlama_id geçersiz.")
    const res = await saveBasketFromConversation(ctx.svc, {
      conversationId: ref.conversationId,
      toolCallId: ref.toolCallId,
      name: input.ad ?? null,
    })
    if (!res) throw new McpToolError("bulunamadi", "Bu fiyatlama bulunamadı.")
    if (!res.ok) throw storageLimit("sepet")
    return {
      data: { sepet_id: res.id, web_adresi: webUrl(`/sepetlerim/${res.id}`) },
      text: "Sepet Sepetlerim'e kaydedildi.",
    }
  },
})

export const sepetleriSil = defineTool({
  name: "sepetleri_sil",
  title: "Sepetleri sil",
  description: `Kayıtlı sepetleri kalıcı olarak siler (en fazla 50). ${TWO_STEP}`,
  input: z.object({ sepet_idleri: idsSchema, onay_kodu: onaySchema }).strict(),
  annotations: DESTRUCTIVE,
  scope: "data.write",
  limit: "write",
  run: async (input, ctx) => {
    const ids = [...new Set(input.sepet_idleri)]
    const found = await Promise.all(ids.map((id) => getBasket(ctx.svc, id)))
    const owned = found.flatMap((d) => (d ? [{ id: d.basket.id, ad: d.basket.name }] : []))
    if (owned.length === 0) throw new McpToolError("bulunamadi", "Sepet bulunamadı.")
    const preview = await confirmStep(ctx, "sepetleri_sil", owned.map((o) => o.id), input.onay_kodu, {
      action: `Silinecek ${owned.length} sepet`,
      items: owned,
    })
    if (preview) return preview
    const { deleted } = await deleteBaskets(ctx.svc, owned.map((o) => o.id))
    return { data: { silinen: deleted }, text: `${deleted} sepet silindi.` }
  },
})

// ─── Fişler ───

export const fisleriListele = defineTool({
  name: "fisleri_listele",
  title: "Fişler",
  description: "Kullanıcının kaydettiği fişleri listeler (sayfa başına 20).",
  input: z.object({ arama: z.string().max(100).optional(), siralama: siralamaSchema, sayfa: sayfaSchema }).strict(),
  annotations: READ,
  scope: "data.read",
  limit: "read",
  run: async (input, ctx) => {
    const sort = RECEIPT_SORT[input.siralama ?? "yeni"]
    const offset = decodeCursor(input.sayfa)
    let rows
    let next: string | null
    if (input.arama?.trim()) {
      const p = page(await searchReceipts(ctx.svc, input.arama, sort), offset)
      rows = p.items
      next = p.next
    } else {
      const res = await listReceiptsPaginated(ctx.svc, { offset, sort, pageSize: PAGE })
      rows = res.items
      next = res.hasMore ? encodeCursor(offset + PAGE) : null
    }
    const fisler = rows.map((r) => ({
      fis_id: r.id,
      ad: r.name,
      market: r.marketName,
      alis_tarihi: r.purchaseDate?.toISOString() ?? null,
      toplam: r.totalAmount ? Number(r.totalAmount) : null,
      olasi_tasarruf: r.potentialSavingsTL ? Number(r.potentialSavingsTL) : null,
      gorsel_var: r.hasImage,
    }))
    return {
      data: { fisler, sonraki_sayfa: next },
      text: fisler.length === 0 ? "Kayıtlı fiş yok." : `${fisler.length} fiş listelendi.`,
    }
  },
})

export const fisGetir = defineTool({
  name: "fis_getir",
  title: "Fiş",
  description: "Kayıtlı bir fişin kalemlerini ve kayıt anındaki karşılaştırmasını döner.",
  input: z.object({ fis_id: idSchema }).strict(),
  annotations: READ,
  scope: "data.read",
  limit: "read",
  run: async (input, ctx) => {
    const detail = await getReceipt(ctx.svc, input.fis_id)
    if (!detail) throw new McpToolError("bulunamadi", "Fiş bulunamadı.")
    const r = detail.receipt
    const fresh = priceFreshness(r.createdAt)
    return {
      data: {
        fis_id: r.id,
        ad: r.name,
        market: r.marketName,
        alis_tarihi: r.purchaseDate?.toISOString() ?? null,
        toplam: r.totalAmount ? Number(r.totalAmount) : null,
        olasi_tasarruf: r.potentialSavingsTL ? Number(r.potentialSavingsTL) : null,
        karsilastirma_yasi: fresh?.ageLabel ?? null,
        kalemler: detail.items.map((it, i) => ({
          sira: i + 1,
          ad: it.rawName,
          miktar: Number(it.quantity),
          fis_birim_fiyati: it.receiptUnitPrice ? Number(it.receiptUnitPrice) : null,
          eslesen_urun: it.matchedName,
          en_iyi_market: it.bestMarket,
          en_iyi_fiyat: it.bestPrice ? Number(it.bestPrice) : null,
          tasarruf_tl: it.savingsTL ? Number(it.savingsTL) : null,
        })),
        web_adresi: webUrl(`/fis-gecmisi/${r.id}`),
      },
      text: `${r.marketName ?? "Fiş"}: ${detail.items.length} kalem.`,
    }
  },
})

export const fisKaydet = defineTool({
  name: "fis_kaydet",
  title: "Fişi kaydet",
  description:
    "fis_karsilastir sonucunu Fişlerim'e kaydeder. Fiş eskiyse tasarruf 0 olarak kaydedilir. Aynı sonuç ikinci kez kaydedilmez.",
  input: z
    .object({ karsilastirma_id: z.string().max(256), ad: z.string().trim().max(100).optional() })
    .strict(),
  annotations: WRITE,
  scope: "data.write",
  limit: "write",
  run: async (input, ctx) => {
    const ref = decodeRecordId("k", input.karsilastirma_id)
    if (!ref) throw new McpToolError("bulunamadi", "karsilastirma_id geçersiz.")
    const res = await saveReceiptFromConversation(ctx.svc, {
      conversationId: ref.conversationId,
      toolCallId: ref.toolCallId,
      name: input.ad ?? null,
    })
    if (!res) throw new McpToolError("bulunamadi", "Bu karşılaştırma bulunamadı.")
    if (!res.ok) throw storageLimit("fiş")
    return {
      data: { fis_id: res.id, web_adresi: webUrl(`/fis-gecmisi/${res.id}`) },
      text: "Fiş Fişlerim'e kaydedildi.",
    }
  },
})

export const fisleriSil = defineTool({
  name: "fisleri_sil",
  title: "Fişleri sil",
  description: `Kayıtlı fişleri ve varsa görsellerini kalıcı olarak siler (en fazla 50). ${TWO_STEP}`,
  input: z.object({ fis_idleri: idsSchema, onay_kodu: onaySchema }).strict(),
  annotations: DESTRUCTIVE,
  scope: "data.write",
  limit: "write",
  run: async (input, ctx) => {
    const ids = [...new Set(input.fis_idleri)]
    const found = await Promise.all(ids.map((id) => getReceipt(ctx.svc, id)))
    const owned = found.flatMap((d) =>
      d ? [{ id: d.receipt.id, ad: d.receipt.name ?? d.receipt.marketName ?? "Fiş" }] : [],
    )
    if (owned.length === 0) throw new McpToolError("bulunamadi", "Fiş bulunamadı.")
    const preview = await confirmStep(ctx, "fisleri_sil", owned.map((o) => o.id), input.onay_kodu, {
      action: `Silinecek ${owned.length} fiş`,
      items: owned,
    })
    if (preview) return preview
    const { deleted } = await deleteReceipts(ctx.svc, owned.map((o) => o.id))
    return { data: { silinen: deleted }, text: `${deleted} fiş silindi.` }
  },
})

// ─── Paylaşım ───

const shareKindSchema = z.enum(["sohbet", "sepet", "fis"])
const KIND: Record<z.infer<typeof shareKindSchema>, ShareKind> = {
  sohbet: "conversation",
  sepet: "basket",
  fis: "receipt",
}
const KIND_TR: Record<ShareKind, string> = { conversation: "sohbet", basket: "sepet", receipt: "fis" }

export const paylasimlariListele = defineTool({
  name: "paylasimlari_listele",
  title: "Paylaşım bağlantıları",
  description: "Kullanıcının herkese açık paylaşım bağlantılarını (sohbet, sepet, fiş) listeler.",
  input: z.object({ sayfa: sayfaSchema }).strict(),
  annotations: READ,
  scope: "data.read",
  limit: "read",
  run: async (input, ctx) => {
    const list = await listSharedLinks(ctx.svc)
    const p = page(list.links, decodeCursor(input.sayfa))
    return {
      data: {
        paylasimlar: p.items.map((l) => ({
          tur: KIND_TR[l.kind],
          id: l.id,
          baslik: l.title,
          adres: webUrl(sharePath(l.kind, l.token)),
          anonim: l.anonymous,
          gorseller_gizli: l.hideImages,
          paylasim_tarihi: l.sharedAt,
        })),
        sonraki_sayfa: p.next,
      },
      text: `${list.links.length} paylaşım bağlantısı var.`,
    }
  },
})

async function shareTitle(
  ctx: Parameters<typeof getConversation>[0],
  kind: ShareKind,
  id: string,
): Promise<string | null> {
  if (kind === "conversation") return (await getConversation(ctx, id))?.title ?? null
  if (kind === "basket") return (await getBasket(ctx, id))?.basket.name ?? null
  const r = await getReceipt(ctx, id)
  return r ? (r.receipt.name ?? r.receipt.marketName ?? "Fiş") : null
}

const SHARE_ERRORS: Record<string, string> = {
  empty: "Paylaşılacak içerik yok.",
  too_large: "İçerik paylaşmak için çok büyük.",
  unsupported: "Bu içerik paylaşılamıyor.",
  rate_limited: "Çok sık paylaşım isteği. Biraz sonra tekrar dene.",
}

export const paylasimOlustur = defineTool({
  name: "paylasim_olustur",
  title: "Paylaşım bağlantısı oluştur",
  description: `Bir sohbeti, sepeti ya da fişi "bağlantıya sahip herkes" ile paylaşır ve bağlantıyı döner. Varsayılan olarak ad gizli ve görseller gizlidir. İçerik herkese açık olacağı için ${TWO_STEP}`,
  input: z
    .object({
      tur: shareKindSchema,
      id: idSchema,
      anonim: z.boolean().optional().describe("Varsayılan true: paylaşımda kullanıcının adı görünmez"),
      gorselleri_gizle: z.boolean().optional().describe("Varsayılan true"),
      onay_kodu: onaySchema,
    })
    .strict(),
  // Veriyi herkese açar: istemci ayrıca onay istesin diye yıkıcı işaretli.
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: true },
  scope: "data.write",
  limit: "write",
  run: async (input, ctx) => {
    const kind = KIND[input.tur]
    const title = await shareTitle(ctx.svc, kind, input.id)
    if (!title) throw new McpToolError("bulunamadi", "Paylaşılacak kayıt bulunamadı.")
    const anonymous = input.anonim ?? true
    const hideImages = input.gorselleri_gizle ?? true
    const preview = await confirmStep(
      ctx,
      `paylasim_olustur:${kind}:${anonymous}:${hideImages}`,
      [input.id],
      input.onay_kodu,
      { action: "Herkese açık bağlantıyla paylaşılacak", items: [{ id: input.id, ad: title }] },
    )
    if (preview) return preview
    const res =
      kind === "conversation"
        ? await shareConversation(ctx.svc, { conversationId: input.id, anonymous, hideImages })
        : await shareRecord(ctx.svc, { kind, recordId: input.id, anonymous, hideImages })
    if (!res.ok) {
      if (res.error === "not_found" || res.error === "unauthorized") {
        throw new McpToolError("bulunamadi", "Paylaşılacak kayıt bulunamadı.")
      }
      throw new McpToolError(
        res.error === "rate_limited" ? "hiz_limiti" : "gecersiz_girdi",
        SHARE_ERRORS[res.error] ?? "Paylaşım oluşturulamadı.",
      )
    }
    const url = webUrl(sharePath(kind, res.share.token))
    return {
      data: { adres: url, anonim: res.share.anonymous, gorseller_gizli: res.share.hideImages, yeni: res.created },
      text: `Paylaşım bağlantısı: ${url}`,
    }
  },
})

export const paylasimiKaldir = defineTool({
  name: "paylasimi_kaldir",
  title: "Paylaşımı kaldır",
  description: `Paylaşım bağlantısını kapatır; bağlantı anında çalışmaz olur. Ya tur + id ver ya da tumu: true. ${TWO_STEP}`,
  input: z
    .object({
      tur: shareKindSchema.optional(),
      id: idSchema.optional(),
      tumu: z.boolean().optional(),
      onay_kodu: onaySchema,
    })
    .strict(),
  annotations: DESTRUCTIVE,
  scope: "data.write",
  limit: "write",
  run: async (input, ctx) => {
    if (input.tumu) {
      const list = await listSharedLinks(ctx.svc)
      if (list.failed.length > 0) {
        throw new McpToolError("servis_kullanilamiyor", "Paylaşımlar şu an listelenemedi. Birazdan tekrar dene.")
      }
      if (list.links.length === 0) return { data: { kaldirilan: 0 }, text: "Paylaşım bağlantısı yok." }
      const preview = await confirmStep(ctx, "paylasimi_kaldir:tumu", ["all"], input.onay_kodu, {
        action: `Kapatılacak ${list.links.length} paylaşım`,
        items: list.links.slice(0, 20).map((l) => ({ id: l.id, ad: l.title })),
      })
      if (preview) return preview
      const res = await unshareSharedLinks(ctx.svc, "all")
      if (!res.ok) throw new McpToolError("servis_kullanilamiyor", "Paylaşımlar kapatılamadı.")
      return { data: { kaldirilan: res.deleted }, text: `${res.deleted} paylaşım kapatıldı.` }
    }
    if (!input.tur || !input.id) {
      throw new McpToolError("gecersiz_girdi", "tur ve id ver ya da tumu: true kullan.")
    }
    const kind = KIND[input.tur]
    const title = await shareTitle(ctx.svc, kind, input.id)
    if (!title) throw new McpToolError("bulunamadi", "Kayıt bulunamadı.")
    const preview = await confirmStep(ctx, `paylasimi_kaldir:${kind}`, [input.id], input.onay_kodu, {
      action: "Paylaşımı kapatılacak",
      items: [{ id: input.id, ad: title }],
    })
    if (preview) return preview
    if (kind === "conversation") await unshareConversation(ctx.svc, input.id)
    else await unshareRecord(ctx.svc, { kind, recordId: input.id })
    return { data: { kaldirildi: true }, text: "Paylaşım kapatıldı." }
  },
})

export const DATA_TOOLS = [
  sohbetleriListele,
  sohbetGetir,
  sohbetGuncelle,
  sohbetleriSil,
  sepetleriListele,
  sepetGetir,
  sepetKaydet,
  sepetleriSil,
  fisleriListele,
  fisGetir,
  fisKaydet,
  fisleriSil,
  paylasimlariListele,
  paylasimOlustur,
  paylasimiKaldir,
]
