export const REPORT_REASONS = ["offensive", "sexual", "dangerous", "misleading", "other"] as const
export type ReportReason = (typeof REPORT_REASONS)[number]

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  offensive: "Saldırgan ya da nefret içeriyor",
  sexual: "Cinsel içerik",
  dangerous: "Tehlikeli ya da zararlı",
  misleading: "Yanlış ya da yanıltıcı",
  other: "Başka bir sorun",
}

export const REPORT_NOTE_MAX = 500
