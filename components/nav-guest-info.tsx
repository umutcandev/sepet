"use client"

import * as React from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { RiArrowRightLine, RiArrowRightUpLine, RiCloseLine } from "@remixicon/react"

import { ClientLogo } from "@/components/mcp/client-logo"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Squircle } from "@/components/ui/squircle"
import { FEEDBACK_NOTICE_KEY, MCP_NOTICE_KEY } from "@/lib/guest-notices"
import { loginDialog } from "@/lib/stores/login-dialog"

const EASE = [0.33, 1, 0.68, 1] as const
const linkClass =
  "mt-3 inline-flex items-center gap-1 text-[0.8125rem] font-medium text-foreground underline-offset-4 transition-colors hover:underline"

// Gizli modda localStorage yazılamazsa kapatma bu oturumda bellekte kalır.
const dismissedInMemory = new Set<string>()
const listeners = new Set<() => void>()

function readFlag(key: string) {
  if (dismissedInMemory.has(key)) return true
  try {
    return window.localStorage.getItem(key) === "1"
  } catch {
    return false
  }
}

function dismiss(key: string) {
  dismissedInMemory.add(key)
  try {
    window.localStorage.setItem(key, "1")
  } catch {}
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  window.addEventListener("storage", listener)
  return () => {
    listeners.delete(listener)
    window.removeEventListener("storage", listener)
  }
}

// Sunucu ve hidrasyon "ikisi de açık" çizer; önceden kapatılanı o arada globals.css gizler.
function useDismissed(key: string) {
  return React.useSyncExternalStore(subscribe, () => readFlag(key), () => false)
}

export function NavGuestInfo() {
  const reduceMotion = useReducedMotion()
  const mcpDismissed = useDismissed(MCP_NOTICE_KEY)
  const feedbackDismissed = useDismissed(FEEDBACK_NOTICE_KEY)

  if (mcpDismissed && feedbackDismissed) return null

  const stacked = !mcpDismissed && !feedbackDismissed
  const transition = reduceMotion ? { duration: 0 } : { duration: 0.35, ease: EASE }

  return (
    <div data-notice-stack className="relative mb-2 group-data-[collapsible=icon]:hidden">
      {!feedbackDismissed && (
        // Öndeki kartın arkasında, üst kenarı hafif taşan soluk kopya; öne gelince akışa girer.
        // layoutDependency: yalnız yığın değişince kayar, sayfa yüklenirken kenar çubuğunun oynamasını izlemez.
        <motion.div
          data-notice="feedback"
          layout="position"
          layoutDependency={stacked}
          initial={false}
          animate={stacked ? { scale: 0.92, opacity: 0.7 } : { scale: 1, opacity: 1 }}
          transition={transition}
          inert={stacked}
          className={stacked ? "absolute inset-x-0 top-0 origin-top" : "origin-top"}
        >
          <NoticeCard
            title="Geri bildirim"
            onDismiss={() => dismiss(FEEDBACK_NOTICE_KEY)}
          >
            <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-muted-foreground">
              Sepet geliştirme aşamasındadır. Bir hata fark edersen ya da fikrin
              varsa GitHub üzerinden bize ulaşabilirsin.
            </p>
            {/* Buton değil bağlantı: altta Oturum Açın düğmesi var, iki dolu yüzey çakışır. */}
            <a
              href="https://github.com/umutcandev/sepet"
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass}
            >
              GitHub&apos;da katkıda bulun
              <RiArrowRightUpLine className="size-3.5" />
            </a>
          </NoticeCard>
        </motion.div>
      )}

      <AnimatePresence mode="popLayout" initial={false}>
        {!mcpDismissed && (
          <motion.div
            key="mcp"
            data-notice="mcp"
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.96 }}
            transition={transition}
            className={stacked ? "relative mt-3.5" : "relative"}
          >
            <NoticeCard
              title="Yapay zeka uygulamanı bağla"
              onDismiss={() => dismiss(MCP_NOTICE_KEY)}
            >
              <p className="mt-1.5 text-[0.8125rem] leading-relaxed text-muted-foreground">
                Sepet&apos;i MCP ile <ClientBadge slug="chatgpt" name="ChatGPT" />,{" "}
                <ClientBadge slug="claude" name="Claude" /> ya da{" "}
                <ClientBadge slug="grok" name="Grok" /> ile kullan, fiyatları
                sohbetten sor. Sepet hesabını şimdi oluştur.
              </p>
              <button type="button" onClick={() => loginDialog.open()} className={linkClass}>
                Giriş yap
                <RiArrowRightLine className="size-3.5" />
              </button>
            </NoticeCard>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

function ClientBadge({ slug, name }: { slug: string; name: string }) {
  return (
    <Badge variant="secondary" className="gap-1 pl-1 align-middle font-normal">
      <ClientLogo slug={slug} className="size-3" />
      {name}
    </Badge>
  )
}

function NoticeCard({
  title,
  onDismiss,
  children,
}: {
  title: string
  onDismiss: () => void
  children: React.ReactNode
}) {
  return (
    // Yüzey reçetesi diğer kartlarla aynı (bkz. featured-post-card): border yok.
    <Squircle radius="xl" effects className="relative bg-card p-3.5 smooth-shadow-ring-sm">
      <Button
        variant="ghost"
        size="icon-xs"
        onClick={onDismiss}
        aria-label="Kapat"
        className="absolute top-2 right-2"
      >
        <RiCloseLine />
      </Button>
      <p className="cn-font-heading pr-6 text-sm leading-snug font-medium text-card-foreground">
        {title}
      </p>
      {children}
    </Squircle>
  )
}
