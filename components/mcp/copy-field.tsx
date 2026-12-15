"use client"

import * as React from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { RiCheckLine, RiFileCopyLine } from "@remixicon/react"

import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/sonner"
import { cn } from "@/lib/utils"

/** Tek satır kod/adres ve sağında kopyala; kopyalanınca ikon kısa süre onaya döner. */
export function CopyField({
  value,
  label = "Kopyala",
  multiline = false,
  className,
}: {
  value: string
  label?: string
  multiline?: boolean
  className?: string
}) {
  const [copied, setCopied] = React.useState(false)
  const reduceMotion = useReducedMotion()
  const timer = React.useRef<number | null>(null)

  React.useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current)
    },
    []
  )

  const copy = () => {
    navigator.clipboard
      .writeText(value)
      .then(() => {
        setCopied(true)
        if (timer.current) window.clearTimeout(timer.current)
        timer.current = window.setTimeout(() => setCopied(false), 1600)
      })
      .catch(() => toast.error("Kopyalanamadı."))
  }

  return (
    <div
      className={cn(
        "relative flex gap-2 rounded-lg bg-muted/40 pl-3 smooth-shadow-ring-xs",
        multiline ? "items-start py-2.5 pr-10" : "h-9 items-center pr-1",
        className
      )}
    >
      {multiline ? (
        <pre className="cn-scrollbar-thin min-w-0 flex-1 overflow-x-auto font-mono text-[0.8125rem] leading-relaxed text-foreground">
          {value}
        </pre>
      ) : (
        <code className="min-w-0 flex-1 truncate font-mono text-[0.8125rem] text-foreground select-all">
          {value}
        </code>
      )}
      <Button
        variant="ghost"
        size="icon-xs"
        hitArea
        aria-label={copied ? "Kopyalandı" : label}
        onClick={copy}
        className={cn(multiline && "absolute top-2 right-2")}
      >
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={copied ? "ok" : "copy"}
            initial={reduceMotion ? false : { opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, scale: 0.6 }}
            transition={{ duration: 0.15 }}
            className="flex"
          >
            {copied ? (
              <RiCheckLine className="size-3.5 text-primary" />
            ) : (
              <RiFileCopyLine className="size-3.5" />
            )}
          </motion.span>
        </AnimatePresence>
      </Button>
    </div>
  )
}
