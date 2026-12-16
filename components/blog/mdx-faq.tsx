import * as React from "react"
import { RiArrowDownSLine, RiArrowUpSLine } from "@remixicon/react"

// Native <details>: kapalı cevaplar da HTML'de kalır (tarayıcı araması, tarayıcılar, değerlendiriciler).
export function Faq({ children }: { children: React.ReactNode }) {
  return <div className="my-6">{children}</div>
}

export function FaqItem({
  question,
  children,
}: {
  question: string
  children: React.ReactNode
}) {
  return (
    <details className="group not-last:border-b border-border">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-4 rounded-lg py-3 font-medium text-foreground outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
        {question}
        <RiArrowDownSLine className="mt-1 size-4 shrink-0 text-muted-foreground group-open:hidden" />
        <RiArrowUpSLine className="mt-1 hidden size-4 shrink-0 text-muted-foreground group-open:inline" />
      </summary>
      <div className="pb-3 [&>p]:my-0 [&>p:not(:last-child)]:mb-4">{children}</div>
    </details>
  )
}
