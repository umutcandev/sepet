import { z } from "zod"

import {
  FoodIngredientsSchema,
  ImageAnalysisSchema,
  MatchResultSchema,
  OptimizationSummarySchema,
  ParsedItemSchema,
  ReceiptComparisonSchema,
  ReceiptOCRItemSchema,
  ReceiptOCRSchema,
  ReceiptStalenessSchema,
  UNIT_VALUES,
  type ImageAnalysis,
  type MatchResult,
  type OptimizationSummary,
  type ReceiptOCR,
} from "@/lib/ai/schemas"
import {
  IMAGE_OMITTED_PART_TYPE,
  SHARED_IMAGE_PART_TYPE,
  SHARED_IMAGES_MAX,
  type SharedMessage,
  type SharedMessageMetadata,
  type SharedPart,
  type SharedToolOutputs,
  type SharedToolType,
} from "./share-types"
import { STOPPED_PART_TYPE } from "./turn-state"

/**
 * Paylaşılan sohbetin anlık görüntüsü: kayıtlı mesajların herkese açık bir
 * sayfada gösterilebilecek, TEMİZLENMİŞ kopyası.
 *
 * Kural izin listesidir: yalnızca sohbet ekranında çizilen part türleri ve
 * onların çizim için gereken alanları kopyaya girer; tanınmayan her şey düşer.
 * Böylece mesajlara ileride eklenecek bir alan kendiliğinden herkese açık hâle
 * gelmez.
 *
 * Bilinçli olarak dışarıda kalanlar:
 *  - Yüklenen görsellerin adresi ve R2 anahtarı. Anahtar kullanıcı kimliğini
 *    taşır (`receipts/{userId}/…`). Paylaşım anında görsel yalnız bir sıra
 *    numarasına dönüşür (`data-shared-image`); anahtarlar kopyanın dışında,
 *    sunucuda tutulur. Görseli göstermek sahibinin tercihidir ("Resimleri
 *    gizle" kapalıysa), gösterilirken de meta verisi (konum dahil) silinir
 *    (bkz. app/paylasim/[token]/gorsel). Numaralanamayan görselin yerine
 *    "görsel paylaşılmadı" işareti konur.
 *  - Modelin düşünme metni ("Düşündüm"). Görsel turunda model fişte okuduğu
 *    her şeyi (mağaza adresi, kart numarasının son haneleri, kasiyer adı)
 *    burada özetleyebiliyor; görseli saklayıp metnini yayımlamak anlamsız olurdu.
 *  - Şube adları, ID'leri ve konumları (`depotName`, `depotId`,
 *    `depotCoords`). Fiyatların alındığı şubeler kullanıcının konumuna en
 *    yakın şubelerdir; oturduğu semti ele verir.
 *  - Tool girdileri, mesaj id'leri, ürün değiştirme durumu (`selection`), iç
 *    hata metinleri (`errorMessage`) ve istemciden gelen ham metadata.
 *    Kullanıcı mesajının part'ları ve metadata'sı istemcinin gönderdiği
 *    haliyle kaydedilir; buradan yalnızca doğrulanmış onay listesi geçer.
 *
 * Fonksiyon saf ve idempotent: hem paylaşım anında hem okurken uygulanır.
 * Okurken uygulanması, buradaki kural sıkılaştırılırsa eski kopyaların da
 * kendiliğinden düzelmesini sağlar. Bedeli: buradaki şemalara default'suz bir
 * alan eklenirse eski kopyalardaki kartlar düşer; bkz. testteki sabit kopya.
 */

/** Tek bir metin part'ının tavanı. Sohbetteki gerçek mesajlar bunun çok altında. */
export const SHARED_TEXT_MAX = 20_000
/** Kopyaya giren azami mesaj sayısı; fazlası paylaşımı reddeder (bkz. lib/data). */
export const SHARED_MESSAGES_MAX = 400
const ERROR_TEXT_MAX = 500
const TITLE_MAX = 100
const NAME_MAX = 200
const APPROVED_ITEMS_MAX = 100

export { IMAGE_OMITTED_PART_TYPE, SHARED_IMAGE_PART_TYPE }
export type { SharedMessage, SharedPart } from "./share-types"

type ToolOutputs = SharedToolOutputs

// ─── Şemalar ───
//
// Mevcut şemalar kullanılır; zod nesneleri tanımadığı anahtarları atar, bu da
// izin listesini alan düzeyine indirir. Eski kayıtlarda bulunmayabilecek
// alanlar default'la tamamlanır (bkz. MatchResultSchema'daki notlar).

const finite = z.number().refine(Number.isFinite)

const ApprovedItemSchema = z.object({
  rawName: z.string().max(NAME_MAX),
  searchQuery: z.string().max(NAME_MAX),
  quantity: finite.refine((n) => n >= 0),
  unit: z.enum(UNIT_VALUES),
  note: z
    .string()
    .max(NAME_MAX)
    .nullish()
    .transform((v) => v ?? null),
})

const ApprovalMetadataSchema = z.object({
  kind: z.literal("basketApproval"),
  payload: z.object({
    items: z.array(ApprovedItemSchema).max(APPROVED_ITEMS_MAX),
  }),
})

const ReceiptContextItemSchema = ReceiptOCRItemSchema.extend({
  unitPrice: z.number().nullable().default(null),
  totalPrice: z.number().nullable().default(null),
})

const LenientImageAnalysisSchema = ImageAnalysisSchema.extend({
  receipt: ReceiptOCRSchema.nullable().default(null),
  food: FoodIngredientsSchema.nullable().default(null),
  unknownReason: z.string().nullable().default(null),
})

const LenientComparisonSchema = ReceiptComparisonSchema.extend({
  staleness: ReceiptStalenessSchema.nullable().default(null),
})

const TOOL_OUTPUT_SCHEMAS = {
  "tool-parseShoppingList": z.object({ items: z.array(ParsedItemSchema) }),
  "tool-parseReceipt": z.object({ ocr: ReceiptOCRSchema }),
  "tool-analyzeImage": z.object({ analysis: LenientImageAnalysisSchema }),
  "tool-lookupProducts": z.object({ matches: z.array(MatchResultSchema) }),
  "tool-summarizeOptimization": OptimizationSummarySchema,
  "tool-basketContext": z.object({
    items: z.array(ApprovedItemSchema),
    matches: z.array(MatchResultSchema),
    summary: OptimizationSummarySchema,
  }),
  "tool-receiptComparison": z.object({
    comparison: LenientComparisonSchema,
    receiptContext: z.object({
      marketName: z.string().nullable().default(null),
      purchaseDate: z.string().nullable().default(null),
      totalAmount: z.number().nullable().default(null),
      items: z.array(ReceiptContextItemSchema),
    }),
    summary: OptimizationSummarySchema,
    matches: z.array(MatchResultSchema),
  }),
} as const

function isSharedToolType(type: string): type is SharedToolType {
  return Object.prototype.hasOwnProperty.call(TOOL_OUTPUT_SCHEMAS, type)
}

// ─── Konum izi bırakan alanlar ───

// Konum anahtarı silinir (null değil): eski kopyalar birebir aynı kalsın.
const noDepot = <T extends { depotCoords?: unknown; depotId?: unknown }>({
  depotCoords: _coords,
  depotId: _depotId,
  ...rest
}: T) => ({ ...rest, depotName: null })

export function stripSummary(summary: OptimizationSummary): OptimizationSummary {
  return {
    ...summary,
    singleMarket: {
      ...summary.singleMarket,
      allocation: summary.singleMarket.allocation.map(noDepot),
    },
    twoMarketCombo: {
      ...summary.twoMarketCombo,
      allocation: summary.twoMarketCombo.allocation.map(noDepot),
    },
  }
}

function stripMatch(match: MatchResult): MatchResult {
  // `selection` kasıtlı olarak düşer: ürün değiştirme ekranının aday havuzu
  // ve kullanıcının elle seçtikleri, salt okunur sayfada kullanılmıyor.
  const { selection: _selection, ...rest } = match
  return {
    ...rest,
    // Ham servis hatası (ör. "upstream_timeout"); arayüz göstermiyor, sayfanın
    // verisine de girmesin. Eşleşmeme sebebi `lookupStatus`ta.
    errorMessage: null,
    marketPrices: match.marketPrices.map((p) => ({ ...p, depotName: null })),
    marketOptions: match.marketOptions.map(noDepot),
  }
}

function sanitizeToolOutput(
  type: SharedToolType,
  output: unknown
): ToolOutputs[SharedToolType] | null {
  const parsed = TOOL_OUTPUT_SCHEMAS[type].safeParse(output)
  if (!parsed.success) return null
  switch (type) {
    case "tool-parseShoppingList": {
      const data = parsed.data as ToolOutputs["tool-parseShoppingList"]
      return { items: data.items }
    }
    case "tool-parseReceipt": {
      const data = parsed.data as { ocr: ReceiptOCR }
      return { ocr: data.ocr, receiptImageUrl: "", receiptImageR2Key: null }
    }
    case "tool-analyzeImage": {
      const data = parsed.data as { analysis: ImageAnalysis }
      return {
        analysis: data.analysis,
        receiptImageUrl: "",
        receiptImageR2Key: null,
      }
    }
    case "tool-lookupProducts": {
      const data = parsed.data as ToolOutputs["tool-lookupProducts"]
      return { matches: data.matches.map(stripMatch) }
    }
    case "tool-summarizeOptimization":
      return stripSummary(parsed.data as OptimizationSummary)
    case "tool-basketContext": {
      const data = parsed.data as ToolOutputs["tool-basketContext"]
      return {
        items: data.items,
        matches: data.matches.map(stripMatch),
        summary: stripSummary(data.summary),
      }
    }
    case "tool-receiptComparison": {
      const data = parsed.data as Omit<
        ToolOutputs["tool-receiptComparison"],
        "receiptContext"
      > & {
        receiptContext: Omit<
          ToolOutputs["tool-receiptComparison"]["receiptContext"],
          "imageUrl" | "imageR2Key"
        >
      }
      return {
        comparison: data.comparison,
        receiptContext: {
          imageUrl: "",
          imageR2Key: null,
          marketName: data.receiptContext.marketName,
          purchaseDate: data.receiptContext.purchaseDate,
          totalAmount: data.receiptContext.totalAmount,
          items: data.receiptContext.items,
        },
        summary: stripSummary(data.summary),
        matches: data.matches.map(stripMatch),
      }
    }
  }
}

// ─── Part'lar ───

type RawPart = {
  type?: unknown
  text?: unknown
  state?: unknown
  output?: unknown
  errorText?: unknown
  mediaType?: unknown
  url?: unknown
  filename?: unknown
  data?: unknown
}

/**
 * Paylaşım anında yüklenen görseli numaralar: sahibine ait bir R2 anahtarıysa
 * sıra numarasını, değilse null döner (bkz. lib/data/conversation-shares).
 * Okurken verilmez; kopyadaki numaralar olduğu gibi doğrulanır.
 */
export type ImageRefCollector = (image: {
  url: string | null
  filename: string | null
}) => number | null

const OMITTED: SharedPart = { type: IMAGE_OMITTED_PART_TYPE, data: {} }

function isImageRef(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value < SHARED_IMAGES_MAX
  )
}

/** Keser ama vekil çiftini bölmez: yarım emoji jsonb'ye yazılamaz. */
export function clipText(value: string, max: number, ellipsis = "…"): string {
  if (value.length <= max) return value
  const end = /[\uD800-\uDBFF]/.test(value.charAt(max - 1)) ? max - 1 : max
  return value.slice(0, end) + ellipsis
}

function asText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null
  const text = clipText(value, max)
  return text.trim() ? text : null
}

const EMPTY_DATA: Record<string, never> = {}

function sanitizeUserPart(
  part: RawPart,
  collectImage?: ImageRefCollector
): SharedPart | null {
  if (part.type === "text") {
    const text = asText(part.text, SHARED_TEXT_MAX)
    return text ? { type: "text", text } : null
  }
  if (part.type === "file") {
    if (
      typeof part.mediaType !== "string" ||
      !part.mediaType.startsWith("image/")
    ) {
      return null
    }
    // Adres ve R2 anahtarı (filename) kopyaya girmez; yalnız sıra numarası.
    const ref = collectImage?.({
      url: typeof part.url === "string" ? part.url : null,
      filename: typeof part.filename === "string" ? part.filename : null,
    })
    return isImageRef(ref)
      ? { type: SHARED_IMAGE_PART_TYPE, data: { ref } }
      : OMITTED
  }
  // Okurken tekrar temizlenen kopyada işaret ve numara yerinde kalır. Kayıttan
  // kopya alınırken (collectImage var) bu tür gerçek bir mesajda bulunmaz;
  // istemcinin uydurduğu numara bir görsele bağlanmasın.
  if (part.type === SHARED_IMAGE_PART_TYPE) {
    if (collectImage) return OMITTED
    const ref = (part.data as { ref?: unknown } | null | undefined)?.ref
    return isImageRef(ref)
      ? { type: SHARED_IMAGE_PART_TYPE, data: { ref } }
      : OMITTED
  }
  if (part.type === IMAGE_OMITTED_PART_TYPE) {
    return { type: IMAGE_OMITTED_PART_TYPE, data: EMPTY_DATA }
  }
  return null
}

function sanitizeAssistantPart(part: RawPart): SharedPart | null {
  const type = typeof part.type === "string" ? part.type : ""
  if (type === "text") {
    const text = asText(part.text, SHARED_TEXT_MAX)
    return text ? { type: "text", text } : null
  }
  if (type === STOPPED_PART_TYPE) {
    return { type: STOPPED_PART_TYPE, data: EMPTY_DATA }
  }
  if (!isSharedToolType(type)) return null
  if (part.state === "output-error") {
    return {
      type,
      state: "output-error",
      errorText:
        asText(part.errorText, ERROR_TEXT_MAX) ??
        "Bir hata oluştu, tekrar deneyebilir misin?",
    }
  }
  // Çıktısı gelmemiş çağrı (durdurulan / yarıda kalan tur) salt okunur
  // sayfada sonsuz bir "yükleniyor" olurdu.
  if (part.state !== "output-available") return null
  const output = sanitizeToolOutput(type, part.output)
  return output
    ? ({ type, state: "output-available", output } as SharedPart)
    : null
}

function sanitizeMetadata(
  role: "user" | "assistant",
  metadata: unknown
): SharedMessageMetadata | undefined {
  if (role !== "user" || !metadata || typeof metadata !== "object") {
    return undefined
  }
  const kind = (metadata as { kind?: unknown }).kind
  if (kind === "receiptApproval") return { kind }
  if (kind !== "basketApproval") return undefined
  const parsed = ApprovalMetadataSchema.safeParse(metadata)
  // Liste geçersizse yalnızca türü kalır: kart yine "Onaylandı" olarak
  // kilitlenir, kalemler taslaktan gösterilir.
  return parsed.success
    ? { kind, payload: { items: parsed.data.payload.items } }
    : { kind }
}

export type StoredMessageLike = {
  role: unknown
  parts: unknown
  metadata?: unknown
}

// "Resimleri gizle" açıkken tanınmayan görselin açıklaması yerine yazılan
// metin (bkz. redactUnknownImageDescriptions).
export const HIDDEN_IMAGE_DESCRIPTION_TEXT =
  "Görseli tanıyamadım; açıklaması paylaşılmadı."

/**
 * "Resimleri gizle" yalnız görsel dosyasını gizliyordu. Görsel ne fiş ne yemek
 * olarak tanınmadığında model ne gördüğünü serbest metinle anlatıyor
 * (unknownReason, ör. "görselde bir kimlik kartı var"); bu cümle hem
 * analyzeImage çıktısında hem de asistanın aynı turdaki metninde aynen
 * duruyordu. Yanlışlıkla yüklenen bir kimlik/kart fotoğrafının içeriği böylece
 * görsel gizliyken de sayfaya çıkardı. Bu tür açıklamalar burada düşer.
 * Fiş satırları ve yemek malzemeleri sohbetin konusu olduğu için kalır.
 */
function redactUnknownImageDescriptions(parts: SharedPart[]): SharedPart[] {
  const reasons = new Set<string>()
  const redacted = parts.map((part) => {
    if (
      part.type !== "tool-analyzeImage" ||
      part.state !== "output-available"
    ) {
      return part
    }
    const analysis = part.output.analysis
    if (analysis.kind !== "unknown") return part
    const reason = analysis.unknownReason?.trim()
    if (reason) reasons.add(reason)
    return {
      ...part,
      output: {
        ...part.output,
        analysis: { ...analysis, unknownReason: null },
      },
    } as SharedPart
  })
  if (reasons.size === 0) return redacted
  return redacted.map((part) =>
    part.type === "text" && reasons.has(part.text.trim())
      ? { type: "text", text: HIDDEN_IMAGE_DESCRIPTION_TEXT }
      : part
  )
}

export function sanitizeMessagesForShare(
  rows: readonly StoredMessageLike[],
  collectImage?: ImageRefCollector,
  options: { hideImageDescriptions?: boolean } = {}
): SharedMessage[] {
  const out: SharedMessage[] = []
  for (const row of rows) {
    if (row.role !== "user" && row.role !== "assistant") continue
    const role = row.role
    const rawParts = Array.isArray(row.parts) ? (row.parts as RawPart[]) : []
    const parts: SharedPart[] = []
    for (const raw of rawParts) {
      if (!raw || typeof raw !== "object") continue
      const part =
        role === "user"
          ? sanitizeUserPart(raw, collectImage)
          : sanitizeAssistantPart(raw)
      if (part) parts.push(part)
    }
    // Boş kalan kullanıcı mesajı düşer. Asistan mesajı boş da olsa yerini
    // korur: sohbette o tur cevaplanmış görünüyorsa (onay kartı kilitli,
    // "Onaylandı") paylaşılan sayfada da öyle görünsün (bkz. resolveApprovalCard).
    if (parts.length === 0 && role === "user") continue
    const metadata = sanitizeMetadata(role, row.metadata)
    out.push({
      // Kayıttaki uuid değil: sayfada yalnızca React anahtarı olarak lazım.
      id: `m${out.length}`,
      role,
      parts:
        role === "assistant" && options.hideImageDescriptions
          ? redactUnknownImageDescriptions(parts)
          : parts,
      ...(metadata ? { metadata } : {}),
    })
  }
  return out
}

export function sanitizeShareTitle(
  title: string,
  fallback = "Paylaşılan sohbet"
): string {
  const trimmed = clipText(title.trim().replace(/\s+/g, " "), TITLE_MAX, "")
  return trimmed || fallback
}
