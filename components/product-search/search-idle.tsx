"use client"

import * as React from "react"

import { HeroAvatarBadge } from "@/components/hero-market-badge"
import { AnimateEnter } from "@/components/motion/animate-enter"
import { PressFx } from "@/components/motion/press-fx"
import { Button } from "@/components/ui/button"
import { useFrozenViewportHeight } from "@/lib/hooks/use-frozen-viewport-height"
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
 * için son aramalar yüklenince başlık kaymaz. `md:pb-32`: ana sayfada masaüstü
 * header'ı akış dışında, burada akışta (64px); fark yarıya bölünür.
 */
export function SearchIdle({
  field,
  onSearch,
}: {
  field: React.ReactNode
  onSearch: (query: string) => void
}) {
  useFrozenViewportHeight()
  const recent = useRecentSearches()

  return (
    <div className="flex min-h-[calc(var(--hero-vh,100svh)-4rem)] flex-col items-center justify-center px-4 pb-16 md:pb-32">
      <div className="flex w-full max-w-2xl flex-col items-center gap-6 sm:max-w-3xl lg:max-w-5xl lg:gap-8 xl:max-w-6xl">
        <div className="flex w-full flex-col items-center gap-3 text-center">
          <AnimateEnter delay={HOME_ENTER.heroBadge}>
            <HeroAvatarBadge
              items={BADGE_PRODUCTS}
              label="Binlerce ürün tek aramada"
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
        {/* z-20: öneri listesi alttaki bölümlerin animasyon katmanının üstünde kalsın. */}
        <AnimateEnter
          delay={HOME_ENTER.heroPrompt}
          className="relative z-20 w-full max-w-3xl"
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
            className="absolute inset-x-0 top-0 flex flex-col gap-8 pb-16"
          >
            {/* Ana sayfadaki hazır prompt çipleri gibi: başlıksız, ortalı. */}
            <ChipList
              items={POPULAR_SEARCHES}
              onSearch={onSearch}
              className="mx-auto max-w-2xl"
            />
            {recent.length > 0 ? (
              <ChipGroup
                title="Son aramaların"
                items={recent}
                onSearch={onSearch}
                action={
                  <Button
                    variant="link-muted"
                    size="inline"
                    className="text-xs"
                    onClick={() => recentSearches.clear()}
                  >
                    Temizle
                  </Button>
                }
              />
            ) : null}
          </AnimateEnter>
        </div>
      </div>
    </div>
  )
}

function ChipGroup({
  title,
  items,
  onSearch,
  action,
}: {
  title: string
  items: readonly string[]
  onSearch: (query: string) => void
  action?: React.ReactNode
}) {
  const id = React.useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <h2 id={id} className="text-xs font-medium text-muted-foreground">
          {title}
        </h2>
        {action}
      </div>
      <ChipList items={items} onSearch={onSearch} />
    </section>
  )
}

function ChipList({
  items,
  onSearch,
  className,
}: {
  items: readonly string[]
  onSearch?: (query: string) => void
  className?: string
}) {
  return (
    <ul className={cn("flex flex-wrap justify-center gap-2", className)}>
      {items.map((q) => (
        <li key={q}>
          <PressFx>
            <Button variant="chip" size="sm" onClick={() => onSearch?.(q)}>
              {q}
            </Button>
          </PressFx>
        </li>
      ))}
    </ul>
  )
}
