import "server-only"

// Servis katmanı: kimliği çağıran doğrular (web: auth(), MCP: Bearer token).
// Buradaki hiçbir modül "use server" olamaz; her fonksiyon userId ile kapsar.
export type ServiceCtx = {
  userId: string
  source: "web" | "mcp"
  clientId?: string
  /** MCP istemcisinin görünen adı; sohbet rozetinde gösterilir. */
  clientName?: string
}

/** Arama sayfası (varsayılan: ilk 200). */
export type SearchRange = { offset: number; limit: number }

export function webCtx(userId: string): ServiceCtx {
  return { userId, source: "web" }
}
