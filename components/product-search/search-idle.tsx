"use client"

import * as React from "react"
import { RiCloseLine, RiHistoryLine } from "@remixicon/react"

import { HeroAvatarBadge } from "@/components/hero-market-badge"
import { AnimateEnter } from "@/components/motion/animate-enter"
import { PressFx } from "@/components/motion/press-fx"
import { Button } from "@/components/ui/button"
import { HOME_PROMPT_CHIPS } from "@/lib/home-hero"
import { HOME_ENTER } from "@/lib/motion"
import { recentSearches, useRecentSearches } from "@/lib/stores/recent-searches"
import { cn } from "@/lib/utils"

// Kahvaltılık, temel gıda, içecek, temizlik ve kişisel bakımdan karışık.
const POPULAR_SEARCHES = [
  "süt",
  "yumurta",
  "beyaz peynir",
  "zeytinyağı",
  "makarna",
  "pirinç",
  "çay",
  "kahve",
  "maden suyu",
  "deterjan",
  "tuvalet kağıdı",
  "şampuan",
]

// Ambalajı kareyi dolduran ürünler: 24px'lik dairede de okunuyor. Görseller
// Kiler'in 64px varyantının yerel kopyası (public/hero-products).
const BADGE_PRODUCTS = [
  { src: "/hero-products/makarna.webp", alt: "Mutlu Çarliston Makarna", query: "makarna" },
  { src: "/hero-products/cay.webp", alt: "Çaykur Çay Çiçeği", query: "çay" },
  { src: "/hero-products/un.webp", alt: "Söke Un", query: "un" },
  { src: "/hero-products/pirinc.webp", alt: "Reis Pirinç", query: "pirinç" },
  { src: "/hero-products/salca.webp", alt: "Tat Domates Salçası", query: "salça" },
]

/**
 * Yerleşim ana sayfa hero'sunun (home-hero.tsx) aynısı: rozet, başlık ve arama
 * alanı oradakilerle aynı noktaya düşer. Ortalanan blok hero'nunkiyle aynı boyda
 * olsun diye arama alanından sonra görünmez bir kopya taşır: prompt (110px) ile
 * arama alanı (56px) farkı + ana sayfanın çip satırı (her genişlikte kendi boyu).
 * Gerçek çipler bu kopyanın üstüne `absolute` biner; yerleşime katılmadıkları
 * için son aramalar yüklenince başlık kaymaz. Masaüstünde header burada da
 * akış dışında, yükseklik sınıfları hero'nunkiyle aynı.
 */
export function SearchIdle({
  field,
  onSearch,
}: {
  field: React.ReactNode
  onSearch: (query: string) => void
}) {
  const recent = useRecentSearches()
  const chips = mergeChips(recent)

  return (
    <div className="flex min-h-[calc(var(--hero-vh,100svh)-4rem)] flex-col items-center justify-center px-4 pb-16 md:min-h-[var(--hero-vh,100svh)]">
      <div className="flex w-full max-w-2xl flex-col items-center gap-6 sm:max-w-3xl lg:max-w-5xl lg:gap-8 xl:max-w-6xl">
        <div className="flex w-full flex-col items-center gap-3 text-center">
          <AnimateEnter delay={HOME_ENTER.heroBadge}>
            <HeroAvatarBadge
              items={BADGE_PRODUCTS}
              label="Fiyatları karşılaştır"
              highlight="Ara"
              onSelect={(i) => onSearch(BADGE_PRODUCTS[i].query)}
              actionLabel={(i) => `“${BADGE_PRODUCTS[i].query}” ara`}
            />
          </AnimateEnter>
          <AnimateEnter delay={HOME_ENTER.heroTitle} className="w-full">
            <h1 className="flex min-h-[2.2em] items-center justify-center cn-font-display text-4xl font-normal sm:min-h-[1.2em] xl:text-5xl">
              <span className="text-balance">Ürün arayalım mı?</span>
            </h1>
          </AnimateEnter>
        </div>
        {/* z-40: öneri listesi çiplerin (z-30) ve alttaki kart bölümünün (z-20) üstünde kalsın. */}
        <AnimateEnter
          delay={HOME_ENTER.heroPrompt}
          className="relative z-40 w-full max-w-3xl"
        >
          {field}
        </AnimateEnter>
        <div className="relative w-full max-w-3xl">
          <div aria-hidden inert className="invisible">
            <div className="h-[54px]" />
            <ChipList items={HOME_PROMPT_CHIPS} className="mx-auto max-w-2xl" />
          </div>
          <AnimateEnter
            delay={HOME_ENTER.heroChips}
            // z-30: çipler alttaki kart bölümünün saydam rampasının üstünde kalsın.
            className="absolute inset-x-0 top-0 z-30 flex flex-col gap-8 pb-16"
          >
            {/* Son aramalar ikonlu ve başta, toplam sabit. */}
            <ChipList
              items={chips}
              onSearch={onSearch}
              className="mx-auto max-w-2xl"
            />
          </AnimateEnter>
        </div>
      </div>
    </div>
  )
}

const MAX_CHIPS = POPULAR_SEARCHES.length
const MAX_RECENT = 4

type Chip = { query: string; recent: boolean }

function mergeChips(recent: readonly string[]): Chip[] {
  const head = recent.slice(0, MAX_RECENT)
  const seen = new Set(head.map((q) => q.toLocaleLowerCase("tr")))
  const rest = POPULAR_SEARCHES.filter((q) => !seen.has(q.toLocaleLowerCase("tr")))
  return [
    ...head.map((query) => ({ query, recent: true })),
    ...rest.map((query) => ({ query, recent: false })),
  ].slice(0, MAX_CHIPS)
}

function ChipList({
  items,
  onSearch,
  className,
}: {
  items: readonly (string | Chip)[]
  onSearch?: (query: string) => void
  className?: string
}) {
  return (
    <ul className={cn("flex flex-wrap justify-center gap-2", className)}>
      {items.map((item) => {
        const { query, recent } = typeof item === "string" ? { query: item, recent: false } : item
        return (
          <li key={query} className="group/chip">
            {/* Silme düğmesi PressFx'in içinde: çip kalkınca onunla birlikte kalkar. */}
            <PressFx className="relative">
              <Button
                variant="chip"
                size="sm"
                onClick={() => onSearch?.(query)}
                // Dokunmatikte çarpı hep açık; metni örtmesin diye yer ayrılır.
                className={recent ? "pointer-coarse:pe-8" : undefined}
              >
                {recent ? (
                  <RiHistoryLine aria-label="Son arama" className="text-muted-foreground" />
                ) : null}
                {query}
              </Button>
              {recent ? (
                // Çarpı metnin üstüne biner; solundaki hafif rampa metni altına soldurur.
                <div className="pointer-events-none absolute inset-y-px end-px flex items-center rounded-e-[calc(min(var(--radius-md),12px)-1px)] bg-(--control) pe-0.75 opacity-0 transition-opacity group-focus-within/chip:opacity-100 group-hover/chip:opacity-100 pointer-coarse:opacity-100 before:absolute before:inset-y-0 before:end-full before:w-3 before:bg-linear-to-l before:from-(--control) before:to-transparent">
                  <button
                    type="button"
                    aria-label={`"${query}" aramasını sil`}
                    onClick={() => recentSearches.remove(query)}
                    className="pointer-events-auto grid size-5 place-items-center rounded-[calc(min(var(--radius-md),12px)-4px)] bg-foreground/8 text-muted-foreground transition-colors outline-none hover:bg-foreground/14 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
                  >
                    <RiCloseLine className="size-3" />
                  </button>
                </div>
              ) : null}
            </PressFx>
          </li>
        )
      })}
    </ul>
  )
}
