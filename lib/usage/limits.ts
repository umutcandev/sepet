// Katman (plan) limitleri — tek kaynak. Yeni bir katman eklemek ya da bir
// limiti değiştirmek = burada bir satır değiştirmek; route/action mantığı sabit.
// `null` = sınırsız, `0` = bu planda yok.
//
// Aylık metrikler (textMessages, imageAnalyses, mcpLookups) usage_counter'da
// tutulur ve her dönem 0'dan başlar. Depolama metrikleri (savedBaskets,
// savedReceipts) anlıktır; mevcut tablolardan COUNT(*) ile okunur.

export type Plan = "free" | "pro"

// Aylık resetlenen, atomik rezerve edilen metrikler. mcpLookups: bağlı MCP
// istemcilerinden yapılan fiyat sorguları; web kotasından ayrı.
export type MeteredMetric = "textMessages" | "imageAnalyses" | "mcpLookups"
// Anlık (depolama) metrikleri.
export type StorageMetric = "savedBaskets" | "savedReceipts"
export type UsageMetric = MeteredMetric | StorageMetric

export const PLAN_LIMITS: Record<Plan, Record<UsageMetric, number | null>> = {
  free: {
    textMessages: 10,
    imageAnalyses: 3,
    mcpLookups: 0,
    savedBaskets: 20,
    savedReceipts: 20,
  },
  pro: {
    textMessages: 60,
    imageAnalyses: 15,
    mcpLookups: 100,
    savedBaskets: null,
    savedReceipts: null,
  },
}

// MCP ürün arama, ürün detayı ve alternatifler: kullanıcı başına ortak günlük sınır.
export const MCP_CATALOG_DAILY_LIMIT = 100

// Sayıyla ifade edilmeyen plan farkları.
export const PLAN_FEATURES: Record<Plan, { mcpPriceTools: boolean }> = {
  free: { mcpPriceTools: false },
  pro: { mcpPriceTools: true },
}

export const MONTHLY_METRICS: readonly UsageMetric[] = [
  "textMessages",
  "imageAnalyses",
  "mcpLookups",
]

export function planLimit(plan: Plan, metric: UsageMetric): number | null {
  return PLAN_LIMITS[plan][metric]
}

// ─── Vitrin metinleri ───
// Limit sayısı kullanıcıya en az beş yerde gösteriliyor (plan kartları, ana
// sayfa tablosu, SSS, mesafeli satış sözleşmesi, llms.txt). Metinler
// PLAN_LIMITS'ten TÜRETİLİR; hiçbir bileşen sayıyı kendi içine yazmaz.

/** `null` = sınırsız. Küçük harfli, cümle içinde kullanmak için. */
export function limitText(value: number | null): string {
  return value === null ? "sınırsız" : String(value)
}

/** Tablo hücresi: "10 / ay", "Sınırsız", "Yok". */
export function limitCell(plan: Plan, metric: UsageMetric): string {
  const v = planLimit(plan, metric)
  if (v === null) return "Sınırsız"
  if (v === 0) return "Yok"
  return MONTHLY_METRICS.includes(metric) ? `${v} / ay` : String(v)
}

export const METRIC_NOUNS: Record<UsageMetric, string> = {
  textMessages: "asistan mesajı",
  imageAnalyses: "görsel analizi",
  mcpLookups: "MCP fiyat sorgusu",
  savedBaskets: "sepet kaydı",
  savedReceipts: "fiş kaydı",
}

/** Madde etiketi: "Aylık 10 asistan mesajı", "Sınırsız sepet kaydı". */
export function limitFeature(plan: Plan, metric: UsageMetric): string {
  const v = planLimit(plan, metric)
  const noun = METRIC_NOUNS[metric]
  if (v === null) return `Sınırsız ${noun}`
  return MONTHLY_METRICS.includes(metric) ? `Aylık ${v} ${noun}` : `${v} ${noun}`
}
