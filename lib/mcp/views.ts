import "server-only"

import type {
  MarketAllocation,
  MatchResult,
  OptimizationSummary,
  ReceiptComparison,
} from "@/lib/ai/schemas"
import type { ProductDetail } from "@/lib/products/types"
import { round2 } from "./helpers"

// Sepet'in iç tiplerini araç çıktısına (Türkçe ASCII alan adları) çevirir.
// "tam" ayrıntıda market fiyatları ve dağılım da gelir; "ozet" bağlamı korur.

export type Detail = "ozet" | "tam"

function status(m: MatchResult): "eslesti" | "eslesmedi" | "servis_hatasi" {
  if (m.lookupStatus === "api_error" || m.lookupStatus === "api_quota") return "servis_hatasi"
  return m.bestMatch ? "eslesti" : "eslesmedi"
}

export function matchView(m: MatchResult, index: number, detail: Detail) {
  const options = [...(m.marketOptions ?? [])].sort((a, b) => a.effectiveCost - b.effectiveCost)
  const cheapest = options[0]
  return {
    sira: index + 1,
    ad: m.rawName,
    miktar: m.quantity,
    birim: m.unit,
    durum: status(m),
    urun: m.bestMatch
      ? { urun_id: m.bestMatch.productId, ad: m.bestMatch.name, marka: m.bestMatch.brand }
      : null,
    en_ucuz: cheapest
      ? { market: cheapest.market, fiyat: round2(cheapest.packagePrice), urun: cheapest.productName }
      : null,
    boyut_uyumsuz: m.sizeMismatch || undefined,
    oneri: m.suggestedQuery ?? undefined,
    ...(detail === "tam"
      ? {
          market_fiyatlari: options.slice(0, 7).map((o) => ({
            market: o.market,
            urun: o.productName,
            fiyat: round2(o.packagePrice),
            birim_fiyat: o.unitPriceLabel,
            sube: o.depotName,
          })),
        }
      : {}),
  }
}

function allocationView(allocation: MarketAllocation[]) {
  return allocation.map((a) => ({
    sira: a.itemIndex != null ? a.itemIndex + 1 : undefined,
    ad: a.rawName,
    market: a.market,
    urun: a.productName,
    fiyat: round2(a.lineTotal),
  }))
}

export function summaryView(s: OptimizationSummary, detail: Detail) {
  const one = s.singleMarket
  const two = s.twoMarketCombo
  return {
    en_ucuz_tek_market:
      one.itemCount > 0
        ? {
            market: one.market,
            toplam: round2(one.total),
            kapsanan_kalem: one.itemCount,
            eksik_kalemler: one.missingItemNames,
            tam_kapsama: one.isFullCoverage,
            ...(detail === "tam" ? { dagilim: allocationView(one.allocation) } : {}),
          }
        : null,
    en_iyi_iki_market:
      two.markets.length > 0
        ? {
            marketler: two.markets,
            toplam: round2(two.total),
            tasarruf_tl: round2(two.savingsTL),
            tasarruf_yuzde: round2(two.savingsPct),
            ...(detail === "tam" ? { dagilim: allocationView(two.allocation) } : {}),
          }
        : null,
    para_birimi: "TRY",
    kalem_sayisi: s.totalItems,
  }
}

const without = (o: unknown, key: string) =>
  o && typeof o === "object" ? Object.fromEntries(Object.entries(o).filter(([k]) => k !== key)) : o

/** "tam" fiyatlama çıktısını "ozet"e indirir (önbellek her zaman tam tutar). */
export function toOzet(data: Record<string, unknown>): Record<string, unknown> {
  return {
    ...data,
    en_ucuz_tek_market: without(data.en_ucuz_tek_market, "dagilim"),
    en_iyi_iki_market: without(data.en_iyi_iki_market, "dagilim"),
    kalemler: Array.isArray(data.kalemler)
      ? data.kalemler.map((k) => without(k, "market_fiyatlari"))
      : data.kalemler,
  }
}

export function productView(p: ProductDetail, maxMarkets = 7) {
  const markets = [...p.markets].sort((a, b) => a.price - b.price).slice(0, maxMarkets)
  return {
    urun_id: p.productId,
    ad: p.name,
    marka: p.brand,
    kategori: p.category,
    en_dusuk_fiyat: round2(p.minPrice),
    en_yuksek_fiyat: round2(p.maxPrice),
    market_sayisi: p.marketCount,
    marketler: markets.map((m) => ({
      market: m.market,
      fiyat: round2(m.price),
      normal_fiyat: m.regularPrice != null ? round2(m.regularPrice) : undefined,
      birim_fiyat: m.unitPrice,
      sube: m.depotName,
      fiyat_tarihi: m.priceModifiedAt,
    })),
  }
}

export function comparisonView(c: ReceiptComparison) {
  return {
    fis_paket_toplami: round2(c.totalReceiptAmount),
    bugun_en_iyi_toplam: round2(c.totalBestAmount),
    tasarruf_tl: round2(c.staleness?.isStale ? 0 : c.totalSavingsTL),
    fis_eski: c.staleness?.isStale ?? false,
    fis_yasi_gun: c.staleness?.ageDays ?? null,
    // ageLabel en az "~1 hafta" der; yalnız bayat fişin uyarısı için anlamlı.
    fis_yasi: c.staleness?.isStale ? c.staleness.ageLabel : null,
    kalemler: c.items.map((it, i) => ({
      sira: i + 1,
      ad: it.rawName,
      fis_birim_fiyati: round2(it.receiptUnitPrice),
      eslesen_urun: it.matchedName,
      en_iyi_market: it.bestMarket,
      en_iyi_fiyat: round2(it.bestPrice),
      tasarruf_tl: round2(it.savingsTL),
      boyut_uyumsuz: it.sizeMismatch || undefined,
    })),
  }
}
