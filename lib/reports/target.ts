type PartLike = { type: string; toolCallId?: unknown; state?: unknown }

/** Yanıtın kayıttaki karşılığını bulan anahtar: çıktısı gelmiş ya da hata vermiş son adım. */
export function reportToolCallId(parts: readonly PartLike[]): string | null {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]
    if (
      p.type.startsWith("tool-") &&
      (p.state === "output-available" || p.state === "output-error") &&
      typeof p.toolCallId === "string" &&
      p.toolCallId
    ) {
      return p.toolCallId
    }
  }
  return null
}
