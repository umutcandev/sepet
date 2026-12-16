"use client"

import * as React from "react"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { RiCloseLine } from "@remixicon/react"

import { useMounted } from "@/hooks/use-mounted"
import { cn } from "@/lib/utils"

const DISMISS_KEY = "sepet:assistant-disclaimer-dismissed"
// Şerit kartın altına bu kadar girer; kart önde (z-10) durup alt kenarı örter.
const TUCK_PX = 12

/** Yazma kartının üstüne yapışık uyarı şeridi; kapatılınca bu tarayıcıda bir daha çıkmaz (bkz. nav-guest-info). */
export function AssistantDisclaimer({ className }: { className?: string }) {
  const mounted = useMounted()
  const reduceMotion = useReducedMotion()
  const [dismissed, setDismissed] = React.useState(() => {
    if (typeof window === "undefined") return false
    try {
      return window.localStorage.getItem(DISMISS_KEY) === "1"
    } catch {
      return false
    }
  })

  const handleDismiss = () => {
    setDismissed(true)
    try {
      window.localStorage.setItem(DISMISS_KEY, "1")
    } catch {
      // Gizli modda kaydedilemez; sonraki ziyarette yine görünür.
    }
  }

  return (
    <AnimatePresence initial={false}>
      {mounted && !dismissed && (
        // Dış kutu yeri tutar ve kırpar; şerit kutunun altından (kartın arkasından) yukarı kayar.
        <motion.div
          key="assistant-disclaimer"
          initial={false}
          animate={{ height: "auto", marginBottom: -TUCK_PX }}
          // Şerit inince yer kapanır; girinti de sönmezse kart 12px zıplardı.
          exit={{ height: 0, marginBottom: 0, transition: { delay: 0.18, duration: 0.2, ease: "easeIn" } }}
          className={cn("overflow-hidden", className)}
        >
          <motion.div
            initial={reduceMotion ? false : { y: "100%" }}
            // Yay ve quint ease-out yolun çoğunu ilk ~80ms'de bitirip "belirme" gibi okunuyordu; cubic dengeli kayar.
            animate={{ y: 0, transition: { duration: 0.55, ease: [0.33, 1, 0.68, 1], delay: 0.35 } }}
            exit={{ y: "100%", transition: { duration: 0.18, ease: "easeIn" } }}
            className="flex items-start gap-2 rounded-t-xl border border-b-0 border-composer-edge bg-accent pt-1.5 pr-1.5 pl-3"
            style={{ paddingBottom: TUCK_PX + 6 }}
          >
            <p className="min-w-0 flex-1 py-0.5 text-xs leading-4 text-pretty text-muted-foreground">
              Asistan yanılabilir. Fiyat, stok ve şube konumu bilgileri her
              zaman doğru ya da güncel olmayabilir.
            </p>
            <button
              type="button"
              onClick={handleDismiss}
              aria-label="Bilgilendirmeyi kapat"
              className="grid size-5 shrink-0 place-items-center rounded-[calc(var(--radius-xl)-6px)] text-muted-foreground transition-colors outline-none hover:bg-foreground/8 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <RiCloseLine className="size-3.5" />
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
