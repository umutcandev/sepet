"use server"

import { auth } from "@/auth"
import { webCtx } from "@/lib/services/context"
import { reportMessage, type ReportInput, type ReportResult } from "@/lib/services/reports"

export async function reportMessageAction(raw: ReportInput): Promise<ReportResult> {
  const session = await auth()
  if (!session?.user?.id) throw new Error("unauthorized")
  return reportMessage(webCtx(session.user.id), "web", raw)
}
