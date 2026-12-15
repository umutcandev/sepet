"use client"

import * as React from "react"
import { RiCheckLine, RiFileCopyLine } from "@remixicon/react"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import { toast } from "@/components/ui/sonner"

/** Salt okunur adres + kopyala; paylaşım diyaloğundaki bağlantı alanıyla aynı kalıp. */
export function CopyField({
  value,
  label = "Kopyala",
  className,
}: {
  value: string
  label?: string
  className?: string
}) {
  const [copied, setCopied] = React.useState(false)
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
    <InputGroup className={className}>
      <InputGroupInput
        readOnly
        value={value}
        aria-label={label}
        onFocus={(e) => e.currentTarget.select()}
        className="text-xs md:text-xs"
      />
      <InputGroupAddon align="inline-end">
        <InputGroupButton
          size="icon-xs"
          aria-label={copied ? "Kopyalandı" : label}
          onClick={copy}
        >
          {copied ? <RiCheckLine /> : <RiFileCopyLine />}
        </InputGroupButton>
      </InputGroupAddon>
    </InputGroup>
  )
}
