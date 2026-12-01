import { generateObject } from "ai"
import {
  BasketDraftOutputSchema,
  ChatTitleSchema,
  ImageAnalysisOutputSchema,
  MatchSelectionSchema,
  QuerySuggestionSchema,
  type BasketDraft,
  type ImageAnalysis,
  type MatchResult,
  type MatchSelection,
  type ParsedItem,
} from "./schemas"
import {
  GEMINI_FLASH,
  GEMINI_FLASH_LITE,
  FLASH_THINKING_BUDGET,
  AI_MAX_RETRIES,
  CLAUDE_HAIKU,
  MATCH_MODEL,
  VISION_MODEL,
  modelSettings,
  resolveModel,
  type AiCallOptions,
} from "./models"
import { devLog, isAbortError, logError, withLlmCall } from "./telemetry"
import { userThought } from "./user-thought"
import { MAX_APPROVAL_ITEMS } from "@/lib/assistant/approval-limits"
import {
  CHAT_TITLE_PROMPT,
  IMAGE_ANALYSIS_PROMPT,
  MATCH_PROMPT,
  PARSE_PROMPT,
  QUERY_SUGGESTION_PROMPT,
  type MatchPromptItem,
} from "./prompts"
import {
  stripQuantityTokens,
  queryGeneralizations,
  searchAlias,
} from "./normalize"
import { POLICY_VERSION, policyFor } from "./match-policy"
import {
  PAGE_SIZE,
  POOL_PAGES,
  getProducts,
  requestProductImages,
  searchBatch,
  searchProductDetails,
  type BatchResult,
} from "@/lib/kiler/api"
import { SEARCH_BATCH_MAX_VARIANTS } from "@/lib/kiler/schemas"
import type { ProductDetail } from "@/lib/products/types"
import {
  DEFAULT_LOCATION,
  type LocationContext,
} from "@/lib/location/context"
import {
  buildMatchResult,
  type CarriedSelection,
  resolveSelection,
  resolveUserSelection,
  selectionKey,
  type Candidate,
  type ItemSelection,
  type PoolOutcome,
} from "./match-result"
import { redis, MATCH_TTL } from "@/lib/redis"
import { verifyDiscountScopes } from "./discount-scope"
import { createHash } from "node:crypto"

/**
 * Bir sorgunun aday havuzu: eşleştirme ile Sepet Özeti'ndeki ürün değiştirme
 * ekranı AYNI havuzu görsün diye tek yerde. Eşleştirmenin araması
 * (search-batch) ile bu arama Kiler'de aynı sayfa cache'ini paylaşır.
 *
 * En az bir marketten gerçek fiyatı olmayan adaylar elenir — bir şube fiyatı
 * yoksa o ürün optimizasyona katkı yapamaz.
 */
export async function searchCandidatePool(
  query: string,
  loc: LocationContext,
): Promise<{ hits: ProductDetail[] }> {
  const { details } = await searchProductDetails(query, loc, { pages: POOL_PAGES })
  return { hits: details.filter((d) => d.markets.length >= 1) }
}

/**
 * Bir kalemin arama varyantları, deneme sırasıyla. Kiler bunları sırayla dener
 * ve en az bir ürününde market fiyatı olan ilk varyantın sonucunu döner.
 * Kısaltma yalnızca sonuç ALINAMAYINCA devreye girdiğinden normal listelerde
 * ("süt", "beyaz peynir") ilk varyant yeter; tavan uzun OCR sorgularında
 * geçerli olur.
 */
function searchVariants(searchQuery: string, rawName: string): string[] {
  const tried = new Set<string>()
  const alias = searchAlias(searchQuery)
  return (
    alias
      ? // Takma adlı terimin kendi araması bilerek alakasız ürün getiriyor
        // (bkz. searchAlias); genelleştirmesi de ("ayçiçek") başka bir ürün.
        [alias, searchQuery]
      : [
          searchQuery,
          // Genelleştirmeler rawName varyantından ÖNCE: ölçümde sonucu kurtaran
          // hep kelime atmak oldu. stripQuantityTokens fiş bağlamında aynı kelime
          // sayısını üretiyor ("omo sivi color" → "omo sıvı color"), yani sıfır
          // sonucu sıfır sonuca çeviriyor ama denemelerden birini harcıyordu.
          ...queryGeneralizations(searchQuery),
          // Son çare: searchQuery hatalı üretilmişse ham ad farklı bir ipucu taşır.
          stripQuantityTokens(rawName),
        ]
  )
    .map((v) => v.trim())
    .filter((v) => v.length >= 2 && !tried.has(v) && tried.add(v))
    .slice(0, SEARCH_BATCH_MAX_VARIANTS)
}

/**
 * Arama fazının üst sınırı. Kiler bir search-batch'e en fazla 60 sn verir;
 * aradaki pay, zaman aşımına uğrayan kalemlerin bir kez daha sorulması içindir.
 */
const SEARCH_PHASE_MS = 70_000
/** Tur deadline'ından aramadan sonraki eşleştirme ve kampanya doğrulamasına kalan pay. */
const AFTER_SEARCH_RESERVE_MS = 40_000

function toPoolOutcome(r: BatchResult): PoolOutcome {
  if (!r.ok) {
    // Geçerli varyantı olmayan kalem "bulunamadı"dır; diğer hatalar geçici
    // servis hatasıdır, "bulunamadı"ya dönüşmez.
    return r.code === "bad_request"
      ? { kind: "no_match" }
      : { kind: "api_error", message: r.code }
  }
  const hits = r.items.filter((d) => d.markets.length >= 1)
  // Sorgu metni kullanıcı içeriğidir → yalnızca dev.
  devLog(
    `[lookupProducts] q="${r.usedVariant}" hits=${r.items.length} withMarket=${hits.length}${r.stale ? " stale" : ""}`,
  )
  if (r.usedVariant === null || hits.length === 0) return { kind: "no_match" }
  return { kind: "hit", hits, query: r.usedVariant, stale: r.stale }
}

/** Üretim logu: notun uzunluğu ya da kontrolde düştüğü (içerik yazılmaz). */
function thoughtLog(raw: string, shown: string | null): string {
  if (shown) return `${shown.length}c`
  return raw.trim() ? "dropped" : "none"
}

/**
 * Haiku düşerse (süresi dolmuş anahtar, Anthropic kesintisi) çağrıyı Gemini'yle
 * bir kez daha dener; yoksa hata sessizce kaliteyi düşürürdü (eşleştirmede hits[0]).
 */
async function withFallback<T>(
  label: string,
  modelId: string,
  fallbackId: string,
  signal: AbortSignal | undefined,
  run: (modelId: string) => Promise<T>,
): Promise<T> {
  try {
    return await run(modelId)
  } catch (err) {
    if (signal?.aborted || isAbortError(err) || modelId === fallbackId) throw err
    logError(`[${label}] ${modelId} failed, falling back to ${fallbackId}`, err)
    return run(fallbackId)
  }
}

export type ImageAnalysisWithReasoning = {
  analysis: ImageAnalysis
  reasoning: string | null
}

export async function analyzeImage(
  imageUrl: string,
  opts: AiCallOptions = {},
): Promise<ImageAnalysisWithReasoning> {
  const { object: output } = await withFallback(
    "analyzeImage",
    VISION_MODEL,
    GEMINI_FLASH,
    opts.signal,
    (modelId) =>
      withLlmCall("analyzeImage", modelId, () =>
        generateObject({
          model: resolveModel(modelId),
          schema: ImageAnalysisOutputSchema,
          abortSignal: opts.signal,
          maxRetries: opts.maxRetries ?? AI_MAX_RETRIES,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: IMAGE_ANALYSIS_PROMPT },
                { type: "image", image: new URL(imageUrl) },
              ],
            },
          ],
          // Düşünce özeti istenmez; kullanıcı "Düşündüm"de modelin `thought` notunu okur.
          ...modelSettings(modelId, { temperature: 0.1, thinkingBudget: 1024 }),
        }),
      ),
  )
  const { thought, ...object } = output
  const reasoning = userThought(thought)
  // Üretim: sınıflandırma + sayılar (içeriksiz). Market adı, tutar, yemek adı
  // ve unknownReason kullanıcı içeriğidir → dev.
  const itemCount =
    object.kind === "receipt"
      ? object.receipt?.items.length
      : object.kind === "food"
        ? object.food?.items.length
        : undefined
  console.log(
    `[analyzeImage] kind=${object.kind} items=${itemCount ?? "-"} ` +
      `thought=${thoughtLog(thought, reasoning)}`,
  )
  devLog(
    "[analyzeImage] detail:",
    object.kind === "receipt"
      ? `market=${object.receipt?.marketName} total=${object.receipt?.totalAmount}`
      : object.kind === "food"
        ? `dish=${object.food?.dishName}`
        : `reason=${object.unknownReason}`,
  )
  return { analysis: capAnalysisItems(object), reasoning }
}

// Model çok uzun bir fiş/liste çıkarırsa onay payload'ı sunucunun kalem
// tavanını aşar ve onay reddedilirdi (bkz. lib/assistant/approval-limits.ts).
function capAnalysisItems(analysis: ImageAnalysis): ImageAnalysis {
  return {
    ...analysis,
    receipt: analysis.receipt
      ? {
          ...analysis.receipt,
          items: analysis.receipt.items.slice(0, MAX_APPROVAL_ITEMS),
        }
      : analysis.receipt,
    food: analysis.food
      ? {
          ...analysis.food,
          items: analysis.food.items.slice(0, MAX_APPROVAL_ITEMS),
        }
      : analysis.food,
  }
}

export async function generateChatTitle(
  userText: string,
  opts: AiCallOptions = {},
): Promise<string> {
  const { object } = await withFallback(
    "generateChatTitle",
    CLAUDE_HAIKU,
    GEMINI_FLASH_LITE,
    opts.signal,
    (modelId) =>
      withLlmCall("generateChatTitle", modelId, () =>
        generateObject({
          model: resolveModel(modelId),
          schema: ChatTitleSchema,
          abortSignal: opts.signal,
          maxRetries: opts.maxRetries ?? AI_MAX_RETRIES,
          prompt: CHAT_TITLE_PROMPT(userText),
          // Başlık düşünme gerektirmiyor; kapalıyken daha hızlı.
          ...modelSettings(modelId, { temperature: 0.2, thinkingBudget: 0 }),
        }),
      ),
  )
  return object.title.trim().replace(/\s+/g, " ").slice(0, 100)
}

export type BasketDraftWithReasoning = {
  draft: BasketDraft
  reasoning: string | null
}

/**
 * @param history Sohbetin önceki turlarının özeti (bkz.
 * lib/assistant/conversation-context.ts). Model "listeyi sen hazırla" ya da
 * "bir de ayran ekle" gibi tek başına eksik mesajları bununla tamamlar.
 */
export async function parseShoppingList(
  rawText: string,
  opts: AiCallOptions = {},
  history = "",
): Promise<BasketDraftWithReasoning> {
  const { object: output } = await withFallback(
    "parseShoppingList",
    CLAUDE_HAIKU,
    GEMINI_FLASH_LITE,
    opts.signal,
    (modelId) =>
      withLlmCall("parseShoppingList", modelId, () =>
        generateObject({
          model: resolveModel(modelId),
          schema: BasketDraftOutputSchema,
          abortSignal: opts.signal,
          maxRetries: opts.maxRetries ?? AI_MAX_RETRIES,
          prompt: PARSE_PROMPT(rawText, history),
          // Düşünce özeti istenmez, bkz. analyzeImage.
          ...modelSettings(modelId, { temperature: 0.1, thinkingBudget: 512 }),
        }),
      ),
  )
  const { thought, ...object } = output
  const reasoning = userThought(thought)
  // Üretim: kaç kalem çıktı (parse kalitesi metriği). Kalem adları ve arama
  // sorguları kullanıcının alışveriş listesidir → dev.
  console.log(
    `[parseShoppingList] items=${object.items.length} ` +
      `thought=${thoughtLog(thought, reasoning)}`,
  )
  devLog(
    "[parseShoppingList] detail:",
    object.items.map((i) => `${i.name} → "${i.searchQuery}"`).join(" | "),
  )
  return {
    draft: { ...object, items: object.items.slice(0, MAX_APPROVAL_ITEMS) },
    reasoning,
  }
}

type HitList = Candidate[]

/**
 * LLM'e gönderilen aday tavanı — asıl darboğaz burasıydı, arama sayfa boyutu
 * değil: havuz ne kadar büyürse büyüsün prompt'a yalnız bu kadarı giriyor.
 *
 * Çekilen havuzun TAMAMINA eşit tutuluyor; çekip atmak hem boşa istek hem de
 * ölçümün gösterdiği kaybı geri getiriyor. Birden fazla markette satılan
 * adayların ilk 12/24/48/72 dilimlerindeki sayısı (2026-08-08, İstanbul 34
 * depo): peynir 0/0/0/4, süt 7/11/15/20, makarna 2/6/13/20, domates 1/6/9/14.
 * Konsolidasyon tam da bu adaylara dayandığından 24'lük tavan "peynir" gibi
 * sorgularda optimizasyona HİÇ malzeme bırakmıyordu.
 *
 * Bedeli: prompt token'ı aday sayısıyla doğrusal artar (~30 token/aday, kalem
 * başına ~2.2K). Düşürmek istersen POOL_PAGES'i azalt — ikisi birlikte
 * hareket etmeli.
 */
const MAX_CANDIDATES = POOL_PAGES * PAGE_SIZE

/**
 * Bir eşleştirme çağrısındaki en fazla kalem; fazlası paralel çağrılara bölünür.
 * Haiku 8 kalemde ~34 sn sürüyor ve süre kalem sayısıyla artıyor, yani tek
 * çağrıda uzun bir liste route'un maxDuration'ını aşardı. Golden set de 8'erli
 * koşuyor (scripts/eval-match.ts), ölçülen şekil üretimdekiyle aynı.
 */
export const MATCH_BATCH_SIZE = 8

/**
 * MATCH_PROMPT'un içeriğinden türetilen kısa sürüm damgası. Eskiden cache anahtarı
 * prompt'a bağlı DEĞİLDİ; prompt kuralı değişince elle `v4` gibi bir sürüm bump'ı
 * yapmak ŞARTTI — unutulursa eski (yanlış) seçimler TTL boyunca servis ediliyordu.
 * Artık prompt şablonunun kendisini hash'leyerek bunu OTOMATİKLEŞTİRİYORUZ: kabul/
 * red kuralları her değiştiğinde damga da değişir ve cache kendiliğinden geçersiz
 * olur. `MATCH_PROMPT([])` sabit aday listesiyle (boş) yalnızca kural metnini verir.
 */
export const MATCH_PROMPT_VERSION = createHash("sha1")
  .update(MATCH_PROMPT([]))
  // MATCH_PROMPT([]) yalnız KURAL bloğunu verir; §13.1 politika satırları
  // kalem bazında enjekte edildiği için oraya hiç girmez. Politika metni
  // değişip kural bloğu aynı kalırsa damga da değişmez ve TTL boyunca eski
  // seçimler servis edilirdi — bu yüzden politika hash'i ayrıca karıştırılır.
  .update(POLICY_VERSION)
  .digest("hex")
  .slice(0, 12)

/**
 * LLM eşleştirme cache anahtarı. Aynı kalem (ham ad + miktar + birim + not) aynı
 * aday kümesi VE aynı prompt sürümüyle gelirse seçim de aynıdır — LLM'i tekrar
 * çağırmaya gerek yok. Prompt sürümü (MATCH_PROMPT_VERSION) anahtara dahil
 * olduğundan kural değişikliği eski seçimleri otomatik geçersiz kılar.
 *
 * Not anahtarın parçası: kullanıcı "konserve olmasın" diye itiraz ettiğinde
 * kalemin geri kalanı aynı kalıyor. Not anahtarda olmasaydı düzeltme turu
 * itiraz edilen seçimi cache'ten aynen geri getirirdi.
 *
 * Kaleme uygulanan politika metni de anahtarın parçası: politika satırı
 * searchQuery'den seçilir (selectMatches) ve searchQuery onay akışlarında
 * istemciden gelir. Yalnız ham ad anahtarda olsaydı, sonuç vermeyen bir sorguyla
 * aynı aday havuzuna düşen (genelleştirme/ham ad yedeği) ama politikasız
 * yapılmış bir seçim, aynı kalemi doğru sorguyla isteyen herkese servis edilirdi.
 *
 * Model de anahtarda: model değişince eskisinin seçimleri TTL boyunca servis edilmez.
 */
function matchCacheKey(item: ParsedItem, hits: HitList): string {
  const payload = JSON.stringify({
    model: MATCH_MODEL,
    rawName: item.name.trim().toLocaleLowerCase("tr-TR"),
    quantity: item.quantity,
    unit: item.unit,
    note: item.note?.trim().toLocaleLowerCase("tr-TR") || null,
    policy: policyFor(searchAlias(item.searchQuery) ?? item.searchQuery),
    candidates: hits
      .slice(0, MAX_CANDIDATES)
      .map((h) => h.productId)
      .sort(),
  })
  return `match:${MATCH_PROMPT_VERSION}:${createHash("sha1").update(payload).digest("hex")}`
}

/**
 * Bir kullanıcıya özel match-cache anahtarı. Birden fazla kalem aynı LLM
 * çağrısına girdiğinde her kalemin seçimi, aynı prompt'taki DİĞER kalemlerin
 * metninden etkilenebilir (kalem adları istemciden gelir). Böyle bir seçim
 * ortak anahtara yazılsaydı, aynı kalemi soran başka kullanıcılara da
 * TTL boyunca servis edilirdi: bir kullanıcı yanına koyduğu yönlendirici bir
 * kalemle herkes için "süt"ün eşleşmesini değiştirebilirdi. Bu yüzden ortak
 * anahtara yalnız tek kalemlik çağrıların seçimi yazılır; çok kalemli
 * çağrınınki yalnız o kullanıcının kendi anahtarına (aynı kullanıcının sonraki
 * turları yine cache'ten okur).
 */
function scopedMatchCacheKey(sharedKey: string, scope: string): string {
  return `${sharedKey}:u:${scope}`
}

/**
 * Adayı olan kalemleri tek bir LLM çağrısında doğru ürüne eşler. Dönüş:
 * promptIndex → seçim. Haiku düşerse Flash'la dener; o da düşerse istisna
 * fırlatır ve çağıran taraf hits[0] davranışına geri düşer.
 *
 * export: golden eval koşucusunun seam'i (lib/ai/eval). Cache mantığı çağıran
 * lookupProducts'ta olduğundan burası cache dışıdır — eval LLM'i ölçer.
 */
export async function selectMatches(
  prepared: Array<{ item: ParsedItem; hits: HitList }>,
  opts: AiCallOptions = {},
): Promise<Map<number, MatchSelection["selections"][number]>> {
  const promptItems: MatchPromptItem[] = prepared.map((p, idx) => ({
    itemIndex: idx,
    rawName: p.item.name,
    quantity: p.item.quantity,
    unit: p.item.unit,
    // §13.1 politika aramasının anahtarı. name ham kullanıcı metni ("1 lt süt"),
    // searchQuery ise PARSE_PROMPT'un normalize ettiği terim ("süt").
    searchQuery: p.item.searchQuery,
    note: p.item.note?.trim() || null,
    candidates: p.hits.slice(0, MAX_CANDIDATES).map((h) => ({
      productId: h.productId,
      name: h.name,
      brand: h.brand,
      category: h.category,
    })),
  }))

  const run = (modelId: string) =>
    withLlmCall("selectMatches", modelId, () =>
      generateObject({
        model: opts.model ?? resolveModel(modelId),
        schema: MatchSelectionSchema,
        abortSignal: opts.signal,
        maxRetries: opts.maxRetries ?? AI_MAX_RETRIES,
        prompt: MATCH_PROMPT(promptItems),
        ...modelSettings(modelId, {
          temperature: 0.1,
          thinkingBudget: opts.thinkingBudget ?? FLASH_THINKING_BUDGET,
          effort: opts.effort,
        }),
      }),
    )
  const modelId = opts.modelId ?? MATCH_MODEL
  // Eval modeli açıkça verir; yedeğe düşmek ölçtüğü modeli gizlerdi.
  const { object } = opts.model
    ? await run(modelId)
    : await withFallback("selectMatches", modelId, GEMINI_FLASH, opts.signal, run)

  const map = new Map<number, MatchSelection["selections"][number]>()
  for (const sel of object.selections) map.set(sel.itemIndex, sel)
  return map
}

/**
 * Taşınan seçimde aday havuzunda OLMAYAN (kullanıcının değiştirme ekranında
 * aramayla eklediği) ürünler ayrıca getirilir. Tur başına tavan: seçimler
 * istemcinin gönderdiği sohbetten okunuyor, sınırsız bırakmak Kiler'e keyfi
 * istek açardı.
 */
const MAX_CARRIED_EXTRA_FETCHES = 12

/** İstenen ID → fiyatlı ürün. Alınamayan ürün haritada yer almaz. */
async function fetchExtraCandidates(
  ids: string[],
  loc: LocationContext,
  opts: AiCallOptions,
  userId: string | undefined,
): Promise<Map<string, ProductDetail>> {
  const out = new Map<string, ProductDetail>()
  try {
    const found = await getProducts(ids, loc, {
      lane: "batch",
      userId,
      signal: opts.signal,
    })
    for (const [id, d] of found) if (d && d.markets.length > 0) out.set(id, d)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error(`[lookupProducts] carried product fetch failed ${message}`)
  }
  return out
}

export type LookupProgress = {
  phase: "search" | "match"
  done: number
  total: number
}

export async function lookupProducts(
  items: ParsedItem[],
  loc: LocationContext = DEFAULT_LOCATION,
  opts: AiCallOptions = {},
  carried: ReadonlyMap<string, CarriedSelection> = new Map(),
  /** Kullanıcıya özel match-cache kapsamı (userId), bkz. scopedMatchCacheKey. */
  cacheScope?: string,
  onProgress?: (p: LookupProgress) => void,
): Promise<{ matches: MatchResult[] }> {
  // Faz 1 — her kalem için aday ürünleri getir.
  let searched = 0
  const results = await searchBatch(
    items.map((item) => ({ variants: searchVariants(item.searchQuery, item.name) })),
    loc,
    {
      deadline: Math.min(
        Date.now() + SEARCH_PHASE_MS,
        (opts.deadline ?? Infinity) - AFTER_SEARCH_RESERVE_MS,
      ),
      userId: cacheScope,
      signal: opts.signal,
      onSettled: () =>
        onProgress?.({ phase: "search", done: ++searched, total: items.length }),
    },
  )
  const outcomes = results.map(toPoolOutcome)
  const failed = outcomes.filter((o) => o.kind === "api_error").length
  if (failed > 0) {
    // Hata üretimde de görünmeli, ama sorgu metni olmadan.
    const codes = [...new Set(results.flatMap((r) => (r.ok ? [] : [r.code])))]
    console.error(
      `[lookupProducts] search failed ${failed}/${items.length} codes=${codes.join(",")}`,
    )
  }

  // index (orijinal item sırası) → optimizasyona girecek seçim.
  const pick = new Map<number, ItemSelection>()
  // index → asistanın seçimi; yalnızca kullanıcı seçimi taşınan kalemlerde
  // `pick`ten farklıdır.
  const aiPick = new Map<number, ItemSelection>()
  const userIds = new Map<number, string[]>()

  // Faz 1b — kullanıcının bu sohbette daha önce seçtiği ürünler. Seçim havuzla
  // kesişiyorsa LLM'e hiç gitmez. Havuzda olmayanlar tek çağrıda getirilir.
  const carriedEntries: Array<{
    index: number
    prev: CarriedSelection
    missing: string[]
  }> = []
  let extraBudget = MAX_CARRIED_EXTRA_FETCHES
  for (const [index, item] of items.entries()) {
    const outcome = outcomes[index]
    if (outcome.kind !== "hit") continue
    const prev = carried.get(selectionKey(item.searchQuery, item.note))
    if (!prev) continue
    const inPool = new Set(outcome.hits.map((h) => h.productId))
    const missing = prev.state.userAcceptedProductIds
      .filter((id) => !inPool.has(id))
      .slice(0, extraBudget)
    extraBudget -= missing.length
    carriedEntries.push({ index, prev, missing })
  }
  const missingIds = carriedEntries.flatMap((e) => e.missing)
  const extras =
    missingIds.length > 0
      ? await fetchExtraCandidates(missingIds, loc, opts, cacheScope)
      : new Map<string, ProductDetail>()

  for (const { index, prev, missing } of carriedEntries) {
    const outcome = outcomes[index]
    if (outcome.kind !== "hit") continue
    const item = items[index]
    const wanted = prev.state.userAcceptedProductIds
    const hits = [
      ...outcome.hits,
      ...missing.flatMap((id) => extras.get(id) ?? []),
    ]
    // Miktar değiştiyse eski "istenen boyut yok" işareti yeni miktara ait değil.
    const sameSize = prev.quantity === item.quantity && prev.unit === item.unit
    const aiSizeMismatch = sameSize ? prev.state.aiSizeMismatch : false
    const user = resolveUserSelection(wanted, hits, {
      previousPrimaryId: prev.primaryProductId,
      aiSizeMismatch,
    })
    if (user.acceptedProductIds.length === 0) continue
    outcomes[index] = { ...outcome, hits }
    pick.set(index, user)
    userIds.set(index, user.acceptedProductIds)
    aiPick.set(index, {
      primaryProductId: null,
      acceptedProductIds: prev.state.aiAcceptedProductIds,
      sizeMismatch: aiSizeMismatch,
    })
  }

  // Faz 2 — adayı olan kalemleri doğru ürüne eşle. Önce match-cache'e bak;
  // yalnızca cache miss olan kalemleri MATCH_BATCH_SIZE'lık paralel LLM çağrılarına gönder.
  const withHits: Array<{ index: number; item: ParsedItem; hits: HitList }> = []
  outcomes.forEach((outcome, index) => {
    if (outcome.kind === "hit" && !pick.has(index)) {
      withHits.push({ index, item: items[index], hits: outcome.hits })
    }
  })
  if (userIds.size > 0) {
    console.log(`[lookupProducts] carried user selections: ${userIds.size}`)
  }

  if (withHits.length > 0) {
    const cacheKeys = withHits.map((e) => matchCacheKey(e.item, e.hits))
    const scopedKeys = cacheScope
      ? cacheKeys.map((k) => scopedMatchCacheKey(k, cacheScope))
      : []
    // Kullanıcının kendi seçimi ortak seçimden önce gelir.
    let cached: (ItemSelection | null)[] = []
    try {
      const values = await redis.mget<(ItemSelection | null)[]>(
        ...scopedKeys,
        ...cacheKeys,
      )
      cached = cacheKeys.map(
        (_, i) =>
          (scopedKeys.length > 0 ? values[i] : null) ??
          values[scopedKeys.length + i] ??
          null,
      )
    } catch (err) {
      logError("[lookupProducts] match cache read failed", err)
      cached = []
    }

    // Cache hit → doğrudan pick'e. Cache miss → LLM kuyruğuna.
    const misses: Array<{ withHitsIdx: number; item: ParsedItem; hits: HitList }> =
      []
    withHits.forEach((entry, i) => {
      const hit = cached[i]
      if (hit) {
        pick.set(entry.index, hit)
      } else {
        misses.push({ withHitsIdx: i, item: entry.item, hits: entry.hits })
      }
    })
    console.log(
      `[lookupProducts] match cache: ${withHits.length - misses.length}/${withHits.length} hit, ${misses.length} → LLM`,
    )

    if (misses.length > 0) {
      const toCache: Array<{ key: string; value: ItemSelection }> = []
      const parts = Array.from(
        { length: Math.ceil(misses.length / MATCH_BATCH_SIZE) },
        (_, i) => misses.slice(i * MATCH_BATCH_SIZE, (i + 1) * MATCH_BATCH_SIZE),
      )
      let matched = 0
      onProgress?.({ phase: "match", done: 0, total: misses.length })
      await Promise.all(
        parts.map(async (part) => {
          let selections: Map<number, MatchSelection["selections"][number]> | null =
            null
          try {
            selections = await selectMatches(
              part.map(({ item, hits }) => ({
                // Politika satırı adayları getiren sorguya aittir: "yağ" için
                // yazılmış politika "yağ" havuzunu anlatır, takma adla gelen
                // ayçiçek yağı havuzunu değil.
                item: { ...item, searchQuery: searchAlias(item.searchQuery) ?? item.searchQuery },
                hits,
              })),
              opts,
            )
          } catch (err) {
            logError(
              "[lookupProducts] match selection failed, falling back to hits[0]",
              err,
            )
          }

          // promptIndex (parça sırası) → orijinal item index'ine geri eşle.
          part.forEach((miss, promptIndex) => {
            const sel = selections?.get(promptIndex)
            const entry = withHits[miss.withHitsIdx]
            // LLM başarısız ya da seçim yok → hits[0]'a geri düş (cache'leme).
            const resolved = resolveSelection(sel, entry.hits)
            pick.set(entry.index, resolved)
            if (!sel) return
            // Bayat havuzla yapılan seçim cache'lenmez.
            const outcome = outcomes[entry.index]
            if (outcome.kind === "hit" && outcome.stale) return
            // Tek kalemlik çağrı: seçimi yalnız o kalemin kendi metni belirledi →
            // ortak anahtara yazılabilir. Çok kalemli çağrı: yalnız kullanıcıya
            // özel anahtara (kapsam yoksa hiç yazılmaz).
            const sharedKey = cacheKeys[miss.withHitsIdx]
            if (part.length === 1) {
              toCache.push({ key: sharedKey, value: resolved })
            } else if (cacheScope) {
              toCache.push({
                key: scopedMatchCacheKey(sharedKey, cacheScope),
                value: resolved,
              })
            }
          })
          matched += part.length
          onProgress?.({ phase: "match", done: matched, total: misses.length })
        }),
      )

      // Yalnızca LLM'in gerçekten cevapladığı seçimleri cache'le.
      if (toCache.length > 0) {
        try {
          const p = redis.pipeline()
          for (const { key, value } of toCache) {
            p.set(key, value, { ex: MATCH_TTL })
          }
          await p.exec()
        } catch (err) {
          logError("[lookupProducts] match cache write failed", err)
        }
      }
    }
  }

  // Faz 3 — sonuçları kur. Arama zaten her adayın market kırılımını getirdiği
  // için ekstra ürün detayı çağrısına gerek yok.
  const matches: MatchResult[] = items.map((item, index) => {
    const selection = pick.get(index) ?? null
    return buildMatchResult({
      item,
      outcome: outcomes[index],
      selection,
      ai: aiPick.get(index) ?? selection,
      userAcceptedProductIds: userIds.get(index) ?? null,
    })
  })
  // Faz 4 — kampanyalı ulusal-zincir seçeneklerinde kampanya şubeye özel mi?
  // Aynı anda kartlarda görünecek ürünlerin görselleri üretime istenir.
  const [verified] = await Promise.all([
    verifyDiscountScopes(matches, loc, {
      userId: cacheScope,
      signal: opts.signal,
    }),
    requestProductImages(
      matches.flatMap((m) => [
        ...(m.bestMatch ? [m.bestMatch.productId] : []),
        ...m.alternatives.map((a) => a.productId),
        ...m.marketOptions.map((o) => o.productId),
      ]),
    ),
  ])
  return { matches: verified }
}

/** Öneri üretilecek en fazla kalem; prompt'u ve doğrulama aramalarını sınırlar. */
const MAX_SUGGESTION_ITEMS = 8
/** Kalem başına doğrulanacak en fazla öneri (her biri bir arama demek). */
const MAX_SUGGESTIONS_PER_ITEM = 2
/** Öneri doğrulama aramalarının süresi; öneri yardımcı bir ekstradır. */
const SUGGESTION_SEARCH_MS = 15_000
/** Turda bundan az süre kaldıysa öneri adımı (LLM + arama) atlanır. */
const SUGGESTION_MIN_MS = 20_000

/**
 * Eşleştirilemeyen kalemlere ("no_match") marketlerde sonuç veren bir
 * alternatif arama terimi bulur ve `suggestedQuery` olarak işler. Kart bunu
 * "Yufka mı demek istedin?" diye sunar; tıklanınca sepet o terimle yeniden
 * eşleştirilir.
 *
 * Model önerisi tek başına gösterilmez: her terim önce aranır, en az bir
 * markette fiyatı olan ürün dönmezse atlanır. Kullanıcıya "şunu dene" deyip
 * yine boş sonuç göstermek öneri vermemekten kötü.
 *
 * Servis hatası (api_error) kalemlerine dokunmaz: orada sorun ad değil.
 * Hata ya da iptal durumunda eşleşmeleri olduğu gibi döndürür; öneri
 * yardımcı bir ekstradır, turu düşürmemeli.
 */
export async function suggestQueries(
  matches: MatchResult[],
  loc: LocationContext = DEFAULT_LOCATION,
  opts: AiCallOptions = {},
  userId?: string,
): Promise<MatchResult[]> {
  const targets = matches
    .map((m, index) => ({ m, index }))
    .filter(({ m }) => m.lookupStatus === "no_match")
    .slice(0, MAX_SUGGESTION_ITEMS)
  if (targets.length === 0) return matches
  if ((opts.deadline ?? Infinity) - Date.now() < SUGGESTION_MIN_MS) {
    console.log(`[suggestQueries] skipped: turn deadline`)
    return matches
  }

  let proposals: Map<number, string[]>
  try {
    const { object } = await withFallback(
      "suggestQueries",
      CLAUDE_HAIKU,
      GEMINI_FLASH_LITE,
      opts.signal,
      (modelId) =>
        withLlmCall("suggestQueries", modelId, () =>
          generateObject({
            model: resolveModel(modelId),
            schema: QuerySuggestionSchema,
            abortSignal: opts.signal,
            maxRetries: opts.maxRetries ?? AI_MAX_RETRIES,
            prompt: QUERY_SUGGESTION_PROMPT(
              targets.map(({ m }, itemIndex) => ({
                itemIndex,
                rawName: m.rawName,
                searchQuery: m.searchQuery,
              })),
            ),
            // Öneriler aramayla doğrulanıyor; düşünme beklemeye değmez.
            ...modelSettings(modelId, { temperature: 0.2, thinkingBudget: 0 }),
          }),
        ),
    )
    proposals = new Map(object.suggestions.map((s) => [s.itemIndex, s.queries]))
  } catch (err) {
    if (!isAbortError(err)) {
      logError("[suggestQueries] suggestion failed", err)
    }
    return matches
  }

  // Her öneri sırayla aranır; ilk fiyatlı sonuç veren öneri kalır (Kiler'in
  // varyant kuralı).
  const results = await searchBatch(
    targets.map(({ m }, itemIndex) => {
      const tried = new Set(
        [m.searchQuery, m.rawName, searchAlias(m.searchQuery) ?? ""]
          .map(stripQuantityTokens)
          .filter(Boolean),
      )
      const variants = (proposals.get(itemIndex) ?? [])
        .map(stripQuantityTokens)
        .filter((q) => q.length >= 2 && !tried.has(q) && tried.add(q))
        .slice(0, MAX_SUGGESTIONS_PER_ITEM)
      return { variants, pages: 1 }
    }),
    loc,
    {
      deadline: Math.min(
        Date.now() + SUGGESTION_SEARCH_MS,
        opts.deadline ?? Infinity,
      ),
      userId,
      signal: opts.signal,
    },
  )
  const verified = results.map((r) => (r.ok ? r.usedVariant : null))
  console.log(
    `[suggestQueries] items=${targets.length} suggested=${verified.filter(Boolean).length}`,
  )

  const byIndex = new Map(targets.map(({ index }, i) => [index, verified[i]]))
  return matches.map((m, i) =>
    byIndex.has(i) ? { ...m, suggestedQuery: byIndex.get(i) ?? null } : m,
  )
}
