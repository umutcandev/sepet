// Tek biçim kaynağı. Daha önce dokuz ayrı dosya kendi Intl örneğini kurup iki
// farklı para biçimi ("27,50 TL" ve "₺27,50") üretiyordu; kullanıcı ürün
// panelinde bir biçim, kayıt sayfasında başkasını görüyordu. Karar: her yerde
// "₺27,50". Yeni bir yerel formatter kurma — buradan import et.

const currencyFmt = new Intl.NumberFormat("tr-TR", {
  style: "currency",
  currency: "TRY",
  maximumFractionDigits: 2,
})

const decimalFmt = new Intl.NumberFormat("tr-TR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/** "₺27,50" — projedeki tek para biçimi. */
export function formatTL(value: number): string {
  return currencyFmt.format(value)
}

/** `formatTL` ama null/NaN toleranslı ("—" fallback). */
export function formatTLOrDash(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—"
  return formatTL(value)
}

/** Sembolsüz ondalık — "₺" zaten bağlamda varsa (ör. tablo başlığında). */
export function formatAmount(value: number): string {
  return decimalFmt.format(value)
}

const percentFmt = new Intl.NumberFormat("tr-TR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})

/** "%0,8" — işaret sayının SOLUNDA, ondalık ayracı virgül. `toFixed(1)` bunun
 *  yerine geçmez: nokta üretir ve aynı satırdaki `formatTL` çıktısıyla
 *  ("₺198,64") çakışır. */
export function formatPercent(value: number): string {
  return `%${percentFmt.format(value)}`
}

// ─── Tarih ───

const dateLongFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "2-digit",
  month: "long",
  year: "numeric",
})

const dateTimeFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "2-digit",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
})

const dateShortFmt = new Intl.DateTimeFormat("tr-TR", {
  day: "2-digit",
  month: "short",
  year: "numeric",
})

type DateInput = Date | string | number

function toDate(value: DateInput): Date {
  return value instanceof Date ? value : new Date(value)
}

/** "08 Ağustos 2026" — detay sayfası başlıkları. */
export function formatDate(value: DateInput): string {
  return dateLongFmt.format(toDate(value))
}

/** "08 Ağustos 2026 17:42" — kayıt zamanı. */
export function formatDateTime(value: DateInput): string {
  return dateTimeFmt.format(toDate(value))
}

/** "08 Ağu 2026" — liste satırları. */
export function formatDateShort(value: DateInput): string {
  return dateShortFmt.format(toDate(value))
}

const relTime = new Intl.RelativeTimeFormat("tr-TR", { numeric: "auto" })

export function formatRelative(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const minutes = Math.round(diffMs / 60_000)
  if (Math.abs(minutes) < 60) return relTime.format(-minutes, "minute")
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return relTime.format(-hours, "hour")
  const days = Math.round(hours / 24)
  return relTime.format(-days, "day")
}

/**
 * Fiyat rozetinin rengi, aynı ürünün en ucuz fiyatına göre yüzde farktan.
 * Aralığı üçe bölmek iki markette %0,5'lik farkı bile kırmızı yapıyordu.
 * - ≤%5 → success (en ucuz ya da ona çok yakın)
 * - ≤%15 → warning (belirgin pahalı)
 * - >%15 → destructive (açıkça pahalı)
 */
export type PriceTier = "success" | "warning" | "destructive"

export function priceTier(price: number, min: number): PriceTier {
  if (min <= 0) return "success"
  const over = (price - min) / min
  if (over <= 0.05) return "success"
  if (over <= 0.15) return "warning"
  return "destructive"
}
