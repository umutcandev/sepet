import "server-only"
import { z } from "zod"

import { nearbyDepots, type NearbyDepot } from "@/lib/kiler/api"
import { TR_PROVINCES } from "@/lib/location/tr-provinces"
import { reverseGeocode } from "@/lib/geo/reverse-geocode"
import { MARKETS } from "@/lib/markets/registry"
import { getLocationContextForUser, saveLocation } from "@/lib/services/location"
import { McpToolError } from "../errors"
import { RADIUS_VALUES, assertTurkey, nearestRadius } from "../helpers"
import { defineTool } from "../tool"

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }

// Her adreste geçen kelimeler uyuşma sayılmaz ("Mahallesi" eşleşmesi gibi).
const GENERIC_ADDRESS_WORDS = new Set([
  "mahallesi", "mahalle", "mah", "merkez", "merkezi", "caddesi", "cadde", "cad",
  "sokak", "sokagi", "sok", "bulvari", "bulvar", "koyu", "ilcesi", "ili", "sitesi",
  "apartmani", "blok", "turkiye", "turkey", "yolu", "meydani", "kume", "evleri",
])

function fold(s: string | null | undefined): string {
  return (s ?? "")
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ı/g, "i")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function chainCounts(depots: NearbyDepot[]) {
  const counts = new Map<string, number>()
  for (const d of depots) counts.set(d.market, (counts.get(d.market) ?? 0) + 1)
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([market, sube_sayisi]) => ({ market, sube_sayisi }))
}

function countsText(depots: NearbyDepot[]): string {
  return chainCounts(depots)
    .map((c) => `${c.market} ${c.sube_sayisi}`)
    .join(", ")
}

// ─── konum_getir ───

export const konumGetir = defineTool({
  name: "konum_getir",
  title: "Kayıtlı konumu getir",
  description:
    "Kullanıcının Sepet'te kayıtlı konumunu, arama yarıçapını ve yakındaki market sayılarını döner. Konum yoksa kayitli: false döner; o zaman kullanıcıya adresini sor ve konum_ayarla kullan.",
  input: z.object({}).strict(),
  annotations: READ,
  scope: "account.read",
  limit: "read",
  run: async (_input, ctx) => {
    const saved = await getLocationContextForUser(ctx.svc.userId)
    if (!saved) {
      return {
        data: { kayitli: false },
        text: "Kullanıcının kayıtlı konumu yok. Adresini sor ve konum_ayarla ile kaydet.",
      }
    }
    const depots = await nearbyDepots(saved.latitude, saved.longitude, saved.distance).catch(
      () => [] as NearbyDepot[],
    )
    const selected = new Set(saved.depots)
    const inUse = selected.size > 0 ? depots.filter((d) => selected.has(d.id)) : depots
    return {
      data: {
        kayitli: true,
        etiket: saved.label,
        enlem: Number(saved.latitude.toFixed(3)),
        boylam: Number(saved.longitude.toFixed(3)),
        yaricap_km: saved.distance,
        sube_secimi: selected.size > 0 ? "secili" : "yakindaki_tumu",
        zincirler: chainCounts(inUse),
        guncellenme: saved.updatedAt?.toISOString() ?? null,
      },
      text: `Kayıtlı konum: ${saved.label ?? "etiketsiz"}, ${saved.distance} km içinde ${inUse.length} market (${countsText(inUse)}).`,
    }
  },
})

// ─── yakindaki_marketler ───

export const yakindakiMarketler = defineTool({
  name: "yakindaki_marketler",
  title: "Yakındaki marketleri bul",
  description:
    "Verilen koordinatın çevresindeki zincir market şubelerini listeler. Hiçbir şey kaydetmez; konum_ayarla öncesi önizleme için kullan.",
  input: z
    .object({
      enlem: z.number().min(-90).max(90),
      boylam: z.number().min(-180).max(180),
      yaricap_km: z.number().int().min(1).max(10).describe("1, 3, 5 ya da 10"),
    })
    .strict(),
  annotations: { ...READ, openWorldHint: true },
  scope: "account.read",
  limit: "location",
  run: async (input) => {
    assertTurkey(input.enlem, input.boylam)
    const radius = nearestRadius(input.yaricap_km)
    const depots = await nearbyDepots(input.enlem, input.boylam, radius)
    const subeler = [...depots]
      .sort((a, b) => (a.distance ?? 99) - (b.distance ?? 99))
      .slice(0, 30)
      .map((d) => ({
        market: d.market,
        sube: d.branch,
        mesafe_km: d.distance != null ? Number(d.distance.toFixed(1)) : null,
      }))
    return {
      data: { yaricap_km: radius, toplam: depots.length, zincirler: chainCounts(depots), subeler },
      text:
        depots.length === 0
          ? `${radius} km içinde market bulunamadı.`
          : `${radius} km içinde ${depots.length} market: ${countsText(depots)}.`,
    }
  },
})

// ─── konum_ayarla ───

const PRECISION = ["tam", "sokak", "mahalle", "ilce", "il"] as const

export const konumAyarla = defineTool({
  name: "konum_ayarla",
  title: "Konumu ayarla",
  description: [
    "Kullanıcının Sepet konumunu kaydeder; fiyatlar bu konumun yakınındaki marketlerden gelir.",
    "- Adresi kullanıcıdan al ve koordinata sen çevir. Koordinatı bilmiyorsan yalnız il ver (il merkezi kullanılır).",
    "- adres: kullanıcının söylediği adres (ör. 'Moda, Kadıköy'). Sunucu koordinatı adresle karşılaştırır; uyuşmazsa kaydetmez.",
    "- Sonuçtaki konumu ve market sayılarını kullanıcıya gösterip onaylat.",
  ].join("\n"),
  input: z
    .object({
      enlem: z.number().min(-90).max(90).optional(),
      boylam: z.number().min(-180).max(180).optional(),
      il: z.string().max(40).optional().describe("Koordinat yoksa: 81 ilden biri"),
      adres: z.string().trim().min(2).max(200),
      hassasiyet: z.enum(PRECISION).describe("tam | sokak | mahalle | ilce | il"),
      yaricap_km: z.number().int().min(1).max(10).optional().describe("1, 3, 5 ya da 10 (varsayılan 5)"),
      zincirler: z
        .array(z.string().max(40))
        .max(10)
        .optional()
        .describe("Yalnız bu zincirler, ör. ['BİM','A101']. Boşsa yakındaki tüm marketler."),
      adres_uyusmazligini_onayla: z
        .boolean()
        .optional()
        .describe("Yalnız kullanıcı çözülen adresi açıkça onayladıysa true"),
    })
    .strict(),
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  scope: "account.write",
  limit: "location",
  run: async (input, ctx) => {
    const hasCoords = input.enlem != null && input.boylam != null
    if (hasCoords === Boolean(input.il) || (input.enlem == null) !== (input.boylam == null)) {
      throw new McpToolError("gecersiz_girdi", "enlem+boylam ya da il alanlarından yalnız birini ver.")
    }

    let lat: number
    let lng: number
    const warnings: string[] = []
    if (hasCoords) {
      lat = input.enlem!
      lng = input.boylam!
      assertTurkey(lat, lng)
    } else {
      const province = TR_PROVINCES.find((p) => fold(p.name) === fold(input.il))
      if (!province) throw new McpToolError("gecersiz_girdi", "İl adı tanınmadı; 81 ilden birini yaz.")
      lat = province.lat
      lng = province.lng
      warnings.push("Konum il merkezine ayarlandı. Daha doğru sonuç için mahalle ya da sokak sor.")
    }
    if (input.hassasiyet === "ilce" && hasCoords) {
      warnings.push("Daha doğru sonuç için mahalle ya da sokak sor.")
    }

    // Uydurma koordinata karşı ana önlem: modelin adresi ile çözülen adres.
    const geo = hasCoords ? await reverseGeocode(lat, lng) : null
    if (geo?.countryCode && geo.countryCode !== "tr") {
      throw new McpToolError(
        "konum_turkiye_disinda",
        "Sepet şu an yalnız Türkiye'de çalışıyor. Kullanıcıya Türkiye'deki bir adres sor.",
      )
    }
    if (geo && !input.adres_uyusmazligini_onayla) {
      const words = (t: string | null) =>
        fold(t).split(" ").filter((w) => w.length > 2 && !GENERIC_ADDRESS_WORDS.has(w))
      const resolved = new Set([geo.province, geo.district, geo.label].flatMap(words))
      const agrees = words(input.adres).some((w) => resolved.has(w))
      if (!agrees && resolved.size > 0) {
        throw new McpToolError(
          "adres_uyusmuyor",
          `Koordinat "${geo.label}" olarak çözüldü, ama kullanıcı "${input.adres}" dedi. Kullanıcıya doğru konumu sor; çözülen adresi onaylarsa adres_uyusmazligini_onayla: true ile tekrar çağır.`,
          { soylenen: input.adres, cozulen: geo.label },
        )
      }
    }

    // En az bir market yoksa kaydetme; bir üst yarıçapı öner.
    const radius = nearestRadius(input.yaricap_km)
    let depots = await nearbyDepots(lat, lng, radius)
    if (input.zincirler?.length) {
      const unknown = input.zincirler.filter((z) => !MARKETS.some((m) => fold(m.name) === fold(z)))
      if (unknown.length > 0) {
        throw new McpToolError(
          "gecersiz_girdi",
          `Tanınmayan zincir: ${unknown.join(", ")}. Geçerli adlar: ${MARKETS.map((m) => m.name).join(", ")}.`,
        )
      }
      const wanted = new Set(input.zincirler.map(fold))
      depots = depots.filter((d) => wanted.has(fold(d.market)))
    }
    if (depots.length === 0) {
      const bigger = RADIUS_VALUES.find((r) => r > radius)
      const around = bigger ? await nearbyDepots(lat, lng, bigger).catch(() => []) : []
      throw new McpToolError(
        "yakinda_market_yok",
        bigger && around.length > 0
          ? `${radius} km içinde market yok; ${bigger} km içinde ${around.length} market var. Kullanıcıya yarıçapı büyütmeyi öner.`
          : `Bu konumun yakınında market bulunamadı.`,
        { yaricap_km: radius, ust_yaricap_km: bigger ?? null, ust_yaricap_market_sayisi: around.length },
      )
    }

    const label = geo?.label ?? input.adres
    const saved = await saveLocation(ctx.svc, {
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      distance: radius,
      label: label.slice(0, 300),
      depotIds: input.zincirler?.length ? depots.map((d) => d.id).slice(0, 500) : [],
    })
    if (!saved.ok) {
      throw new McpToolError(
        saved.error === "swapped_coordinates" ? "koordinatlar_ters" : "konum_turkiye_disinda",
        "Konum kaydedilemedi: Türkiye içinde bir konum gerekli.",
      )
    }
    return {
      data: {
        kaydedildi: true,
        etiket: label,
        adres_dogrulandi: geo !== null,
        yaricap_km: radius,
        market_sayisi: depots.length,
        zincirler: chainCounts(depots),
        uyarilar: warnings,
      },
      text: [
        `Konum kaydedildi: ${label}. ${radius} km içinde ${depots.length} market (${countsText(depots)}).`,
        ...warnings,
        "Bu konumu kullanıcıya gösterip onaylat.",
      ].join(" "),
    }
  },
})

export const LOCATION_TOOLS = [konumGetir, yakindakiMarketler, konumAyarla]
