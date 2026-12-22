import { messageToMarkdown } from "@/lib/assistant/message-markdown"

type PartLike = { type: string; text?: unknown }

export const ANSWER_MAX = 20_000
export const PROMPT_MAX = 4_000
export const EMPTY_ANSWER = "[Görünür içerik yok]"

/** Postgres'in reddettiği karakterler: NUL ve eşi olmayan surrogate. */
export function cleanText(text: string): string {
  return text.replaceAll("\u0000", "").replace(/\p{Surrogate}/gu, "")
}

function textOf(parts: readonly PartLike[], type: string): string {
  return parts
    .filter((p) => p.type === type && typeof p.text === "string")
    .map((p) => (p.text as string).trim())
    .filter(Boolean)
    .join("\n\n")
}

/** Metin başta durur: uzun tablolar kesilse de o kalır. */
export function answerSnapshot(parts: readonly PartLike[]): string {
  const sections = [
    ["Metin", textOf(parts, "text")],
    ["Düşündüm", textOf(parts, "reasoning")],
    [
      "Kartlar",
      messageToMarkdown({
        role: "assistant",
        parts: parts.filter((p) => p.type !== "text"),
      }),
    ],
  ]
  const out = sections
    .filter(([, body]) => body)
    .map(([title, body]) => `## ${title}\n\n${body}`)
    .join("\n\n")
  return cleanText(out.slice(0, ANSWER_MAX)) || EMPTY_ANSWER
}

export function promptSnapshot(parts: readonly PartLike[]): string {
  return cleanText(messageToMarkdown({ role: "user", parts }).slice(0, PROMPT_MAX))
}
