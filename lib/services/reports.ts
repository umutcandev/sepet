import "server-only"
import { z } from "zod"

import { db, contentReports } from "@/lib/db"
import { logError } from "@/lib/ai/telemetry"
import { reportCreateSchema } from "@/lib/api/v1/schemas"
import {
  findAssistantMessageByToolCall,
  findPreviousUserMessage,
} from "@/lib/data/conversations"
import { sendMail } from "@/lib/email/mailer"
import { contentReportEmail } from "@/lib/email/templates"
import { REPORT_REASON_LABELS, type ReportReason } from "@/lib/reports/reasons"
import { answerSnapshot, cleanText, promptSnapshot } from "@/lib/reports/snapshot"
import { reportLimiter, reportMailLimiter } from "@/lib/security/rate-limit"
import type { ServiceCtx } from "./context"

export const reportInputSchema = reportCreateSchema.extend({ conversationId: z.uuid() })
export type ReportInput = z.input<typeof reportInputSchema>

export type ReportSource = "web" | "android"

export type ReportResult =
  /** duplicate: yanıt daha önce bildirilmiş, bu istek kaydedilmedi. */
  | { ok: true; duplicate: boolean }
  | { ok: false; error: "invalid" | "not_found" | "failed" }
  | { ok: false; error: "rate_limited"; retryAfter: number }

type Parts = Parameters<typeof answerSnapshot>[0]

/** Yanıtın metni istemciden değil sohbet kaydından kopyalanır; aynı yanıt tek kez kaydedilir. */
export async function reportMessage(
  ctx: ServiceCtx,
  source: ReportSource,
  raw: ReportInput,
): Promise<ReportResult> {
  const parsed = reportInputSchema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: "invalid" }
  const { conversationId, toolCallId, reason, note } = parsed.data

  let created: { id: string; createdAt: Date } | undefined
  try {
    const message = await findAssistantMessageByToolCall(conversationId, ctx.userId, toolCallId)
    if (!message || !Array.isArray(message.parts)) return { ok: false, error: "not_found" }

    // Durdurulan yanıt kayda geç girebilir: 404 sonrası yeniden denemeler sayılmasın.
    const { success, reset } = await reportLimiter.limit(`user:${ctx.userId}`)
    if (!success) {
      const retryAfter = Math.max(1, Math.ceil((reset - Date.now()) / 1000))
      return { ok: false, error: "rate_limited", retryAfter }
    }

    const previous = await findPreviousUserMessage(conversationId, message.sequence)
    const rows = await db
      .insert(contentReports)
      .values({
        userId: ctx.userId,
        messageId: message.id,
        source,
        reason,
        note: cleanText(note ?? "").trim() || null,
        prompt: Array.isArray(previous) ? promptSnapshot(previous as Parts) || null : null,
        answer: answerSnapshot(message.parts as Parts),
      })
      .onConflictDoNothing({ target: contentReports.messageId })
      .returning({ id: contentReports.id, createdAt: contentReports.createdAt })
    created = rows[0]
  } catch (err) {
    logError("[reports] report failed", err)
    return { ok: false, error: "failed" }
  }

  if (!created) return { ok: true, duplicate: true }
  await notify(created, source, reason)
  return { ok: true, duplicate: false }
}

// Bildirim kaydedildi; buradaki hata isteği düşürmez (tekrar denemede e-posta gitmezdi).
async function notify(
  report: { id: string; createdAt: Date },
  source: ReportSource,
  reason: ReportReason,
): Promise<void> {
  const to = process.env.REPORTS_EMAIL
  if (!to) {
    console.error("[reports] REPORTS_EMAIL ayarlı değil")
    return
  }
  try {
    const { success } = await reportMailLimiter.limit("all")
    if (!success) {
      console.error("[reports] günlük e-posta tavanı doldu")
      return
    }
  } catch (err) {
    logError("[reports] mail limiter failed", err)
  }
  try {
    const mail = contentReportEmail({
      ...report,
      source,
      reasonLabel: REPORT_REASON_LABELS[reason],
    })
    await sendMail({ to, ...mail })
  } catch (err) {
    logError("[reports] mail failed", err)
  }
}
