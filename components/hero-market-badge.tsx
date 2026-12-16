"use client"

import * as React from "react"
import Link from "next/link"
import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { RiArrowRightSLine } from "@remixicon/react"

import { SPRING_SLIDE } from "@/lib/motion"

// Sıra, kayan pencerenin sırasını belirler.
const LOGOS = [
  { src: "/market-logos/a101.webp", alt: "A101" },
  { src: "/market-logos/migros.webp", alt: "Migros" },
  { src: "/market-logos/sok.webp", alt: "ŞOK" },
  { src: "/market-logos/bim.webp", alt: "BİM" },
  { src: "/market-logos/tarim-kredi.webp", alt: "Tarım Kredi" },
  { src: "/market-logos/carrefoursa.webp", alt: "CarrefourSA" },
  { src: "/market-logos/hakmar-express.webp", alt: "Hakmar Express" },
] as const

// Aynı anda gösterilen görsel sayısı ve her adım arasındaki süre.
const WINDOW_SIZE = 3
const STEP_MS = 500

// Ok ikonunun yay ayarı: hover'da hafif zıplayan, kısa bir jest.
const ARROW_SPRING = { type: "spring", stiffness: 420, damping: 17 } as const

// Fare üzerinde değilken ok arada bir hafifçe kıpırdar.
const ARROW_IDLE = {
  duration: 1.2,
  repeat: Infinity,
  repeatDelay: 3.2,
  ease: "easeInOut",
} as const

const BADGE_CLASS =
  "group inline-flex cursor-pointer items-center gap-2 rounded-full bg-control smooth-shadow-ring-xs py-1 pr-2 pl-1 select-none"

export function HeroMarketBadge() {
  return (
    <HeroAvatarBadge
      items={LOGOS}
      label="Listeni oluştur"
      highlight="Asistan"
      href="/asistan"
    />
  )
}

/**
 * Hero rozeti: üst üste binen yuvarlak görseller + soluk etiket + kalın vurgu + ok. Fare üzerindeyken
 * görsel penceresi kayar. `onSelect` öndeki görselin sırasını alır.
 */
export function HeroAvatarBadge({
  items,
  label,
  highlight,
  href,
  onSelect,
  actionLabel,
}: {
  items: readonly { src: string; alt: string }[]
  label: string
  highlight?: string
  href?: string
  onSelect?: (index: number) => void
  /** Buton hâlinde erişilebilir ad: görsel adları yerine tıklayınca ne olacağı. */
  actionLabel?: (index: number) => string
}) {
  const reduceMotion = useReducedMotion()
  const [start, setStart] = React.useState(0)
  const [hovering, setHovering] = React.useState(false)

  React.useEffect(() => {
    if (!hovering || reduceMotion) return
    const id = setInterval(() => {
      setStart((s) => (s + 1) % items.length)
    }, STEP_MS)
    return () => clearInterval(id)
  }, [hovering, reduceMotion, items.length])

  // Görünen pencere; index görselin AnimatePresence kimliği.
  const windowItems = Array.from({ length: WINDOW_SIZE }, (_, i) => {
    const index = (start + i) % items.length
    return { ...items[index], index }
  })

  const arrowActive = hovering && !reduceMotion
  const arrowIdle = !hovering && !reduceMotion

  const content = (
    <>
      <div className="flex -space-x-2">
        <AnimatePresence mode="popLayout" initial={false}>
          {windowItems.map((item) => (
            <motion.div
              key={item.index}
              layout
              initial={{ opacity: 0, scale: 0.5, x: 12 }}
              animate={{ opacity: 1, scale: 1, x: 0 }}
              exit={{ opacity: 0, scale: 0.5, x: -12 }}
              transition={{
                ...SPRING_SLIDE,
                opacity: { duration: 0.2, ease: "easeOut" },
              }}
              className="relative size-6 shrink-0 rounded-full ring-2 ring-control"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.src}
                alt={item.alt}
                decoding="async"
                className="size-full rounded-full object-cover"
              />
              {/* Beyaz arka planlı görseller açık zeminde kaybolmasın diye ince kenar. */}
              <span className="pointer-events-none absolute inset-0 rounded-full border border-black/10 dark:border-white/10" />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <span className="flex items-baseline gap-1.5 text-[0.8125rem]">
        <span className="text-muted-foreground">{label}</span>
        {highlight ? (
          <span className="font-semibold text-muted-foreground transition-colors group-hover:text-foreground">
            {highlight}
          </span>
        ) : null}
      </span>

      <motion.span
        animate={{
          scale: arrowActive ? 1.18 : 1,
          x: arrowActive ? 1 : arrowIdle ? [0, 3, 0] : 0,
        }}
        transition={{
          scale: ARROW_SPRING,
          x: arrowIdle ? ARROW_IDLE : ARROW_SPRING,
        }}
        className="text-muted-foreground transition-colors group-hover:text-foreground"
      >
        <RiArrowRightSLine className="size-4" />
      </motion.span>
    </>
  )

  const hover = {
    onMouseEnter: () => setHovering(true),
    onMouseLeave: () => setHovering(false),
  }

  return href ? (
    <Link href={href} className={BADGE_CLASS} {...hover}>
      {content}
    </Link>
  ) : (
    <button
      type="button"
      className={BADGE_CLASS}
      aria-label={actionLabel ? `${label}: ${actionLabel(start)}` : undefined}
      onClick={() => onSelect?.(start)}
      {...hover}
    >
      {content}
    </button>
  )
}
