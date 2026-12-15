// MCP hata kodları. Bir kez yayınlandıktan sonra DEĞİŞMEZ (istemciler okuyor).
export const MCP_ERROR_CODES = [
  "kota_doldu",
  "pro_gerekli",
  "hiz_limiti",
  "kayit_limiti_doldu",
  "konum_gerekli",
  "konum_turkiye_disinda",
  "koordinatlar_ters",
  "adres_uyusmuyor",
  "yakinda_market_yok",
  "bulunamadi",
  "gecersiz_girdi",
  "onay_gerekli",
  "servis_kullanilamiyor",
] as const

export type McpErrorCode = (typeof MCP_ERROR_CODES)[number]

/** Araç içinden atılır; sarmalayıcı HTTP 200 + isError + structuredContent'e çevirir. */
export class McpToolError extends Error {
  constructor(
    readonly code: McpErrorCode,
    message: string,
    readonly extra: Record<string, unknown> = {},
    /** Kotalı araçta rezerve edilen hak iade edilsin mi. */
    readonly refund = true,
  ) {
    super(message)
  }
}

export const PLANS_URL = "https://www.trysepet.com/#planlar"

export type ToolResult = {
  content: Array<{ type: "text"; text: string }>
  structuredContent?: Record<string, unknown>
  isError?: boolean
}

// Tekrar denemenin işe yarayacağı kodlar; diğerlerinde model döngüye girmemeli.
const RETRYABLE: ReadonlySet<McpErrorCode> = new Set([
  "hiz_limiti",
  "servis_kullanilamiyor",
  "gecersiz_girdi",
  "konum_gerekli",
  "onay_gerekli",
  "adres_uyusmuyor",
  "koordinatlar_ters",
])

export function errorResult(err: McpToolError): ToolResult {
  const structuredContent = {
    hata: { kod: err.code, ...err.extra, tekrar_dene: RETRYABLE.has(err.code) },
  }
  return {
    isError: true,
    content: [
      { type: "text", text: err.message },
      { type: "text", text: JSON.stringify(structuredContent) },
    ],
    structuredContent,
  }
}
