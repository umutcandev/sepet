"use client"

import * as React from "react"

import { Squircle } from "@/components/ui/squircle"
import {
  A101Wordmark,
  BimWordmark,
  CarrefourSaWordmark,
  HakmarExpressWordmark,
  MigrosWordmark,
  SokWordmark,
  TarimKrediWordmark,
} from "@/components/market-wordmarks"

// Yükseklikler eşit mürekkep alanına göre: h ≈ 44 / √(en/boy oranı).
const MARKETS = [
  { Logo: BimWordmark, name: "BİM", size: "h-7 @lg/markets:h-9" },
  { Logo: A101Wordmark, name: "A101", size: "h-[22px] @lg/markets:h-7" },
  { Logo: SokWordmark, name: "ŞOK", size: "h-8 @lg/markets:h-11" },
  { Logo: MigrosWordmark, name: "Migros", size: "h-[19px] @lg/markets:h-6" },
  {
    Logo: CarrefourSaWordmark,
    name: "CarrefourSA",
    size: "h-[18px] @lg/markets:h-[22px]",
  },
  {
    Logo: TarimKrediWordmark,
    name: "Tarım Kredi",
    size: "h-[21px] @lg/markets:h-[26px]",
  },
  {
    Logo: HakmarExpressWordmark,
    name: "Hakmar Express",
    size: "h-[26px] @lg/markets:h-8",
  },
]

const GAP = 3
const ADVANCE_MS = 2800
const RESUME_MS = 4500

/** Liste iki kez basılır; kaydırma bir kopya boyunda sarılarak dikişsiz döngü kurulur. */
function useLoopingAutoScroll(
  ref: React.RefObject<HTMLUListElement | null>,
  count: number
) {
  React.useEffect(() => {
    const el = ref.current
    if (!el) return

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")

    const stepOf = () => {
      const first = el.firstElementChild as HTMLElement | null
      return first ? first.offsetWidth + GAP : 0
    }
    const isScrollable = () => el.scrollWidth - el.clientWidth > 1

    let paused = false
    let programmatic = false
    let programmaticTimer: ReturnType<typeof setTimeout> | undefined
    let resumeTimer: ReturnType<typeof setTimeout> | undefined

    const advance = () => {
      if (paused || reduced.matches || !isScrollable()) return
      const step = stepOf()
      if (!step) return

      const period = step * count
      // Sarma ilerlemeden önce ve anlık: yumuşak kaydırmanın ortasında zıplatır.
      if (el.scrollLeft >= period - 1) el.scrollLeft -= period

      programmatic = true
      clearTimeout(programmaticTimer)
      programmaticTimer = setTimeout(() => {
        programmatic = false
      }, 700)
      el.scrollTo({ left: el.scrollLeft + step, behavior: "smooth" })
    }

    let interval = setInterval(advance, ADVANCE_MS)

    const onScroll = () => {
      if (programmatic || !isScrollable()) return
      const step = stepOf()
      if (!step) return

      const period = step * count
      const max = el.scrollWidth - el.clientWidth
      if (el.scrollLeft <= 0) el.scrollLeft = period
      else if (el.scrollLeft >= max - 1) el.scrollLeft = max - period
    }

    const pause = () => {
      paused = true
      clearTimeout(resumeTimer)
    }
    const scheduleResume = () => {
      clearTimeout(resumeTimer)
      resumeTimer = setTimeout(() => {
        paused = false
      }, RESUME_MS)
    }

    el.addEventListener("scroll", onScroll, { passive: true })
    el.addEventListener("pointerdown", pause)
    el.addEventListener("pointerup", scheduleResume)
    el.addEventListener("pointercancel", scheduleResume)
    // Sekme arkadayken ilerleme durur.
    const onVisibility = () => {
      clearInterval(interval)
      if (!document.hidden) interval = setInterval(advance, ADVANCE_MS)
    }
    document.addEventListener("visibilitychange", onVisibility)

    return () => {
      clearInterval(interval)
      clearTimeout(programmaticTimer)
      clearTimeout(resumeTimer)
      el.removeEventListener("scroll", onScroll)
      el.removeEventListener("pointerdown", pause)
      el.removeEventListener("pointerup", scheduleResume)
      el.removeEventListener("pointercancel", scheduleResume)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [ref, count])
}

const FIXED = 3

// Bilerek padding/negatif margin yok: komşu kutuların köşeleri sızıyordu.
const RAIL =
  "snap-x snap-mandatory [scrollbar-width:none] gap-[3px] overflow-x-auto [&::-webkit-scrollbar]:hidden"

export function MarketLogoTrack() {
  const mobileRef = React.useRef<HTMLUListElement>(null)
  const rowRef = React.useRef<HTMLUListElement>(null)
  useLoopingAutoScroll(mobileRef, MARKETS.length)
  useLoopingAutoScroll(rowRef, MARKETS.length - FIXED)

  return (
    // Mobilde tek ray; geniş kapta üstte sabit üç kutu, altta kayan ray.
    <div className="grid gap-[3px]">
      <ul ref={mobileRef} className={`flex ${RAIL} @lg/markets:hidden`}>
        <Loop markets={MARKETS} visible={2} width="w-[calc(50%-1.5px)]" />
      </ul>
      <ul className="hidden grid-cols-3 gap-[3px] @lg/markets:grid">
        {MARKETS.slice(0, FIXED).map((market) => (
          <Tile key={market.name} market={market} />
        ))}
      </ul>
      <ul ref={rowRef} className={`hidden ${RAIL} @lg/markets:flex`}>
        <Loop
          markets={MARKETS.slice(FIXED)}
          visible={3}
          width="w-[calc((100%-6px)/3)]"
        />
      </ul>
    </div>
  )
}

function Loop({
  markets,
  visible,
  width,
}: {
  markets: typeof MARKETS
  visible: number
  width: string
}) {
  const copies = markets.length > visible ? [0, 1] : [0]
  return copies.map((copy) =>
    markets.map((market) => (
      <Tile
        key={`${copy}-${market.name}`}
        market={market}
        hidden={copy === 1}
        className={`shrink-0 snap-start ${width}`}
      />
    ))
  )
}

function Tile({
  market: { Logo, size },
  hidden,
  className = "",
}: {
  market: (typeof MARKETS)[number]
  hidden?: boolean
  className?: string
}) {
  return (
    <li aria-hidden={hidden || undefined} className={`grid ${className}`}>
      <Squircle
        radius="xl"
        effects
        className="flex aspect-[4/3] items-center justify-center border border-hairline bg-[var(--home-tile)] bg-clip-padding p-4 @lg/markets:p-6 pointer-coarse:bg-clip-border"
      >
        <Logo className={`${size} w-auto max-w-full text-primary`} />
      </Squircle>
    </li>
  )
}
