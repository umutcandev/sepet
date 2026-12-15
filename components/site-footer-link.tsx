"use client"

import Link from "next/link"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { getAssistantLinks, type AssistantLink } from "@/lib/ai-assistants"
import { cn } from "@/lib/utils"

// Client'ta olmalı: sunucudan gelen asChild zinciri (Tooltip > Button > a)
// Radix Slot'ta lazy element olarak null render edip hydration'ı bozuyordu.
// prompt sunucuda kurulur; SITE_URL istemcide farklı çözülebilir.
const DATIVE: Record<AssistantLink["key"], string> = {
  chatgpt: "ChatGPT'ye",
  claude: "Claude'a",
  gemini: "Gemini'ye",
  grok: "Grok'a",
}

export function FooterAssistantLinks({ prompt }: { prompt: string }) {
  return (
    <div className="flex items-center gap-2">
      {getAssistantLinks(prompt).map(({ key, href, icon: Icon }) => (
        <Tooltip key={key}>
          <TooltipTrigger asChild>
            <Button
              asChild
              variant="outline"
              size="icon"
              aria-label={`Sepet'i ${DATIVE[key]} sor`}
              className="text-muted-foreground hover:text-foreground"
            >
              <a href={href} target="_blank" rel="noopener noreferrer">
                <Icon className="size-4" />
              </a>
            </Button>
          </TooltipTrigger>
          <TooltipContent>Sepet&apos;i {DATIVE[key]} sor</TooltipContent>
        </Tooltip>
      ))}
    </div>
  )
}

export function FooterLink({
  href,
  external,
  className,
  children,
}: {
  href: string
  external?: boolean
  className?: string
  children: React.ReactNode
}) {
  const linkClassName = cn(
    "text-sm font-medium text-muted-foreground transition-colors hover:text-foreground",
    className
  )

  return external ? (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={linkClassName}
    >
      {children}
    </a>
  ) : (
    <Link href={href} className={linkClassName}>
      {children}
    </Link>
  )
}
