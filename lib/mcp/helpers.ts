import "server-only"
import { z } from "zod"

import { UNIT_VALUES, type Unit } from "@/lib/ai/schemas"
import { stripQuantityTokens } from "@/lib/ai/normalize"
import { checkTurkeyLocation } from "@/lib/geo/turkey-bounds"
import type { LocationContext } from "@/lib/location/context"
import { getLocationContextForUser } from "@/lib/services/location"
import { ISSUER } from "@/lib/oauth/config"
import { McpToolError } from "./errors"

export const RADIUS_VALUES = [1, 3, 5, 10] as const

// ─── Ortak girdi parçaları ───

export const birimSchema = z
  .string()
  .max(16)
  .describe("adet | kg | g | l | ml | paket")

export const konumSchema = z
  .object({
    enlem: z.number().min(-90).max(90),
    boylam: z.number().min(-180).max(180),
    yaricap_km: z.number().int().min(1).max(10).optional(),
  })
  .strict()
  .describe("Kayıtlı konum yerine bu sorgu için kullanılacak konum (kaydedilmez).")

// Kimlikler düz string: format/pattern bazı istemcilerin dar şema desteğine takılır; sunucu isUuid ile doğrular.
export const idSchema = z.string().min(1).max(40)

export const sayfaSchema = z
  .string()
  .max(32)
  .optional()
  .describe("Önceki yanıttaki sonraki_sayfa değeri.")

const UNIT_ALIASES: Record<string, Unit> = {
  adet: "adet",
  ad: "adet",
  tane: "adet",
  pcs: "adet",
  pc: "adet",
  piece: "adet",
  kg: "kg",
  kilo: "kg",
  kilogram: "kg",
  g: "g",
  gr: "g",
  gram: "g",
  l: "l",
  lt: "l",
  litre: "l",
  liter: "l",
  ml: "ml",
  mililitre: "ml",
  paket: "paket",
  pk: "paket",
  pack: "paket",
  kutu: "paket",
  şişe: "adet",
  sise: "adet",
}

/** Zayıf modellerin enum dışı birimlerini hataya düşürmeden çevirir. */
export function normalizeUnit(raw: string | undefined): Unit {
  // tr küçültme ASCII "I"yı "ı" yapar ("KILO" → "kılo"); ikisi de denenir.
  const tr = (raw ?? "").trim().toLocaleLowerCase("tr").replace(/\.$/, "")
  for (const key of [tr, tr.replace(/ı/g, "i")]) {
    if ((UNIT_VALUES as readonly string[]).includes(key)) return key as Unit
    if (UNIT_ALIASES[key]) return UNIT_ALIASES[key]
  }
  return "adet"
}

/** arama_terimi yoksa addan deterministik türetilir (marka/miktar atılır). */
export function searchTermFor(name: string, given?: string): string {
  const term = (given ?? "").trim() || stripQuantityTokens(name).trim() || name.trim()
  return term.toLocaleLowerCase("tr").slice(0, 100)
}

// ─── Konum ───

export function assertTurkey(lat: number, lng: number): void {
  const tr = checkTurkeyLocation(lat, lng)
  if (tr.ok) return
  if (tr.reason === "swapped_coordinates") {
    throw new McpToolError(
      "koordinatlar_ters",
      "Enlem ve boylam yer değiştirmiş görünüyor. Değerleri düzeltip tekrar dene.",
    )
  }
  throw new McpToolError(
    "konum_turkiye_disinda",
    "Sepet şu an yalnız Türkiye'de çalışıyor. Kullanıcıya Türkiye'deki bir adres sor.",
  )
}

export function nearestRadius(km: number | undefined): number {
  if (!km) return 5
  return RADIUS_VALUES.find((r) => r >= km) ?? 10
}

/** Parametre ya da kayıtlı konum; ikisi de yoksa İstanbul'a DÜŞMEZ. */
export async function resolveLocation(
  userId: string,
  konum?: { enlem: number; boylam: number; yaricap_km?: number },
): Promise<LocationContext> {
  if (konum) {
    assertTurkey(konum.enlem, konum.boylam)
    return {
      latitude: konum.enlem,
      longitude: konum.boylam,
      distance: nearestRadius(konum.yaricap_km),
      depots: [],
    }
  }
  const saved = await getLocationContextForUser(userId)
  if (!saved) {
    throw new McpToolError(
      "konum_gerekli",
      "Kullanıcının kayıtlı konumu yok. Kullanıcıya adresini sor ve bu sorgu için konum parametresini ver; konum_ayarla aracın varsa kalıcı olarak da kaydedebilirsin.",
    )
  }
  return {
    latitude: saved.latitude,
    longitude: saved.longitude,
    distance: saved.distance,
    depots: saved.depots,
  }
}

// ─── Biçim ───

const tl = new Intl.NumberFormat("tr-TR", { style: "currency", currency: "TRY" })

export function money(n: number | null | undefined): string {
  return n == null ? "—" : tl.format(n)
}

export function round2(n: number | null | undefined): number | null {
  return n == null ? null : Math.round(n * 100) / 100
}

export function webUrl(path: string): string {
  return `${ISSUER}${path}`
}

/** Offset sayfalaması için opak imleç. */
export function encodeCursor(offset: number): string {
  return Buffer.from(String(offset)).toString("base64url")
}

export function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0
  const n = Number(Buffer.from(cursor, "base64url").toString("utf8"))
  return Number.isInteger(n) && n >= 0 && n < 100_000 ? n : 0
}
