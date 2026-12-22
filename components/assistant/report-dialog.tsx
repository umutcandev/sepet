"use client"

import * as React from "react"

import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import { FormError } from "@/components/ui/form-error"
import { Label } from "@/components/ui/label"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import {
  ResponsiveDialog,
  ResponsiveDialogBody,
  ResponsiveDialogContent,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"
import { toast } from "@/components/ui/sonner"
import { Textarea } from "@/components/ui/textarea"
import { reportMessageAction } from "@/lib/actions/reports"
import {
  REPORT_NOTE_MAX,
  REPORT_REASONS,
  REPORT_REASON_LABELS,
  type ReportReason,
} from "@/lib/reports/reasons"

const FAILED_TEXT = "Bildirim gönderilemedi. Tekrar dener misin?"

const ERROR_TEXT: Record<string, string> = {
  rate_limited: "Çok sık bildirim gönderdin. Biraz sonra tekrar dene.",
  not_found:
    "Bu yanıt henüz kaydedilmemiş olabilir. Birkaç saniye sonra tekrar dene.",
}

export function ReportDialog({
  conversationId,
  toolCallId,
  onClose,
}: {
  conversationId: string | undefined
  /** Bildirilen yanıtın adımı; null ise pencere kapalı. */
  toolCallId: string | null
  onClose: () => void
}) {
  const open = !!conversationId && toolCallId !== null
  // Kapanış animasyonu sürerken form yerinde kalsın.
  const [target, setTarget] = React.useState(toolCallId)
  if (toolCallId !== null && toolCallId !== target) setTarget(toolCallId)
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <ResponsiveDialogContent
        className="sm:max-w-md"
        aria-describedby={undefined}
      >
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Yanıtı bildir</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        {conversationId && target ? (
          <ReportForm
            key={target}
            open={open}
            conversationId={conversationId}
            toolCallId={target}
            onClose={onClose}
          />
        ) : null}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  )
}

function ReportForm({
  open,
  conversationId,
  toolCallId,
  onClose,
}: {
  open: boolean
  conversationId: string
  toolCallId: string
  onClose: () => void
}) {
  const id = React.useId()
  const [reason, setReason] = React.useState<ReportReason | null>(null)
  const [note, setNote] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState("")
  const live = React.useRef(false)

  React.useEffect(() => {
    live.current = open
    return () => {
      live.current = false
    }
  }, [open])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!reason || busy) return
    setBusy(true)
    setError("")
    const res = await reportMessageAction({
      conversationId,
      toolCallId,
      reason,
      note,
    }).catch(() => null)
    const failure = res?.ok
      ? null
      : ((res && ERROR_TEXT[res.error]) ?? FAILED_TEXT)
    if (res?.ok) {
      if (res.duplicate) toast.message("Bu yanıtı daha önce bildirdin.")
      else toast.success("Bildirimin alındı, teşekkürler.")
    }
    // Gönderim sürerken kapatıldıysa: hata gösterilecek pencere yok, onClose da
    // bu arada açılmış başka bir bildirimi kapatırdı.
    if (!live.current) {
      if (failure) toast.error(failure)
      return
    }
    setBusy(false)
    if (failure) setError(failure)
    else onClose()
  }

  return (
    <form
      onSubmit={submit}
      className="flex min-h-0 flex-1 flex-col md:gap-4"
    >
      <ResponsiveDialogBody className="min-h-0 flex-1 overflow-y-auto">
        <RadioGroup
          value={reason ?? ""}
          onValueChange={(v) => setReason(v as ReportReason)}
          aria-label="Bildirme sebebi"
          disabled={busy}
          className="gap-0"
        >
          {REPORT_REASONS.map((r) => (
            <div key={r} className="flex items-center gap-2.5">
              <RadioGroupItem id={`${id}-${r}`} value={r} />
              <Label
                htmlFor={`${id}-${r}`}
                className="flex-1 py-2 leading-snug font-normal"
              >
                {REPORT_REASON_LABELS[r]}
              </Label>
            </div>
          ))}
        </RadioGroup>
        <Field>
          <FieldLabel htmlFor={`${id}-note`}>Not (isteğe bağlı)</FieldLabel>
          <Textarea
            id={`${id}-note`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={REPORT_NOTE_MAX}
            disabled={busy}
            className="max-h-32"
          />
        </Field>
      </ResponsiveDialogBody>
      <FormError className="px-4 md:px-0">{error}</FormError>
      <ResponsiveDialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={busy}
        >
          Vazgeç
        </Button>
        <Button type="submit" variant="default" disabled={!reason || busy}>
          {busy ? "Gönderiliyor…" : "Gönder"}
        </Button>
      </ResponsiveDialogFooter>
    </form>
  )
}
