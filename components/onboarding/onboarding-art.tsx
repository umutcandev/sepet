"use client"

import * as React from "react"
import { motion, useReducedMotion } from "motion/react"
import {
  RiArrowLeftLine,
  RiCheckLine,
  RiMenuLine,
  RiMore2Fill,
} from "@remixicon/react"

import { MarketLogo } from "@/components/market-logo"
import { EASE_OUT_EXPO } from "@/lib/motion"
import { cn } from "@/lib/utils"

/*
 * Onboarding görselleri. Telefonlu sahnelerde (liste, barkod, sepetler) kart
 * ortadaki cihazın iki yanından birden taşıyor; fiş ve yemekte sağda kaynak,
 * solda ondan çıkan kart duruyor. Sahne iki temada da koyu: `dark`
 * sınıfı token'ları kilitliyor. Fiyatlar örnek.
 *
 * Sahne 408px genişlikte tasarlandı ve kutusuyla birlikte ölçekleniyor:
 * `--spacing` ve yazı boyları kutunun genişliğinden (cqw) geliyor. Bu yüzden
 * içeride rem ya da px ölçü yok, yalnız spacing basamakları var.
 */

export type OnboardingArtId = "liste" | "fis" | "yemek" | "barkod" | "sepetler"

const SCENES: Record<
  OnboardingArtId,
  { ground: string; motif: string; centered?: boolean }
> = {
  liste: { ground: "#1d4b50", motif: "#93ccc6", centered: true },
  fis: { ground: "#6b2620", motif: "#ec6a3c" },
  yemek: { ground: "#3e4824", motif: "#b3c25e" },
  barkod: { ground: "#1f3352", motif: "#9dbbe3", centered: true },
  sepetler: { ground: "#f2a53a", motif: "#c4481c", centered: true },
}

/** Adım değişince desen sonradan gelmesin diye pencere açılırken indirilir. */
export function preloadOnboardingArt() {
  for (const id of Object.keys(SCENES))
    new Image().src = `/onboarding/${id}.svg`
}

export function OnboardingArt({ id }: { id: OnboardingArtId }) {
  const { ground, motif, centered } = SCENES[id]
  const mask = `url(/onboarding/${id}.svg) center / cover no-repeat`
  return (
    <div
      aria-hidden
      className="dark @container relative aspect-video w-full overflow-hidden rounded-lg bg-background text-foreground select-none"
    >
      <div className="absolute inset-0 [--art-lg:calc(var(--spacing)*4)] [--art-md:calc(var(--spacing)*3)] [--art-sm:calc(var(--spacing)*2.75)] [--art-xs:calc(var(--spacing)*2.4)] [--spacing:calc(100cqw/102)]">
        <div
          className={cn(
            "absolute top-1/2 aspect-square -translate-y-1/2 overflow-hidden rounded-full",
            centered
              ? "left-1/2 h-[150%] -translate-x-1/2"
              : "-right-[9%] h-[128%]"
          )}
          style={{ backgroundColor: ground }}
        >
          <div
            className="absolute inset-0"
            style={{ backgroundColor: motif, mask, WebkitMask: mask }}
          />
        </div>
        {id === "liste" && <ListScene />}
        {id === "fis" && <ReceiptScene />}
        {id === "yemek" && <DishScene />}
        {id === "barkod" && <BarcodeScene />}
        {id === "sepetler" && <SavedScene />}
      </div>
    </div>
  )
}

/* ── Sahneler ─────────────────────────────────────────────────────────────── */

function ListScene() {
  return (
    <>
      <Phone>
        <PhoneBar icon={RiMenuLine} />
        <div className="px-2.5 pt-1">
          <div className="ml-auto w-fit rounded-xl rounded-br-sm bg-primary px-2 py-1.5 text-(length:--art-xs)/[1.5] whitespace-nowrap text-primary-foreground">
            30 yumurta, 1 kilo peynir, 2 litre süt
          </div>
        </div>
      </Phone>
      <Result title="Listeni onayla" centered className="top-[45%]">
        {[
          ["Yumurta", "30 adet"],
          ["Beyaz peynir", "1 kg"],
          ["Süt", "2 l"],
        ].map(([name, amount]) => (
          <Line key={name} className="min-h-7">
            <RiCheckLine className="size-3.5 text-muted-foreground" />
            {name}
            <span className="ml-auto text-muted-foreground">{amount}</span>
          </Line>
        ))}
      </Result>
    </>
  )
}

function ReceiptScene() {
  return (
    <>
      <Rise className="absolute top-[8%] right-[7.5%] w-36 rotate-3">
        <div className="onboarding-paper bg-[#fffbf5] px-3 pt-3 pb-5 text-(length:--art-xs)/[1.6] text-[#3d2418]">
          <div className="pb-1.5 text-center text-(length:--art-sm) font-medium">
            MİGROS
          </div>
          <div className="border-y border-dashed border-[#3d2418]/30 py-1.5">
            {[
              ["B.PEYNİR 500G", "142,90"],
              ["Y.YAĞLI SÜT", "69,00"],
              ["YUMURTA 30LU", "134,90"],
            ].map(([name, price]) => (
              <div
                key={name}
                className="flex justify-between whitespace-nowrap"
              >
                <span>{name}</span>
                <span>{price}</span>
              </div>
            ))}
          </div>
          <div className="flex justify-between pt-1.5 text-(length:--art-sm) font-medium">
            <span>TOPLAM</span>
            <span>₺346,80</span>
          </div>
          <Barcode className="mt-3 h-6 w-full" />
        </div>
      </Rise>
      <Result title="Fiş karşılaştırması" className="top-1/2 -translate-y-1/2">
        <div className="grid grid-cols-2 px-2.5 py-2">
          <Total label="Fişteki fiyatlar" value="₺346,80" />
          <Total label="En iyi fiyatlar" value="₺308,30" />
        </div>
        <Line>
          <MarketLogo name="A101" size="xs" />
          Beyaz peynir
          <span className="ml-auto font-medium">₺119,00</span>
        </Line>
        <Line>
          <Saving>₺38,50 tasarruf</Saving>
        </Line>
      </Result>
    </>
  )
}

function DishScene() {
  return (
    <>
      {/* Desenli daire tabak yerine geçiyor, köşeler kamera vizörü. */}
      <Rise className="absolute top-[18%] right-[8.5%] aspect-square h-[64%]">
        {[
          "top-0 left-0 rounded-tl-lg border-t-3 border-l-3",
          "top-0 right-0 rounded-tr-lg border-t-3 border-r-3",
          "bottom-0 left-0 rounded-bl-lg border-b-3 border-l-3",
          "right-0 bottom-0 rounded-br-lg border-r-3 border-b-3",
        ].map((corner) => (
          <span
            key={corner}
            className={cn("absolute size-7 border-[#fff8f0]", corner)}
          />
        ))}
      </Rise>
      <Result
        title="Menemen"
        side="4 kişilik"
        className="top-1/2 -translate-y-1/2"
      >
        {[
          ["ŞOK", "Domates", "₺34,90"],
          ["BİM", "Sivri biber", "₺24,50"],
          ["A101", "Yumurta", "₺42,00"],
        ].map(([market, name, price]) => (
          <Line key={name}>
            <MarketLogo name={market} size="xs" />
            {name}
            <span className="ml-auto font-medium">{price}</span>
          </Line>
        ))}
      </Result>
    </>
  )
}

function BarcodeScene() {
  return (
    <>
      <Phone>
        <PhoneBar icon={RiArrowLeftLine} title="Barkod" />
        <div className="mx-2.5 mt-1 rounded-lg bg-[#fff8f0] px-4 py-2 text-[#3d2418]">
          <Barcode className="h-6 w-full" />
        </div>
      </Phone>
      <Result title="Yarım yağlı süt" side="1 L" centered className="top-[43%]">
        {[
          ["BİM", "₺29,90"],
          ["A101", "₺31,50"],
          ["Migros", "₺34,50"],
        ].map(([market, price], i) => (
          <Line key={market} className="min-h-7">
            <MarketLogo name={market} size="xs" />
            {market}
            {i === 0 && <Saving>En ucuz</Saving>}
            <span className="ml-auto font-medium">{price}</span>
          </Line>
        ))}
      </Result>
    </>
  )
}

function SavedScene() {
  return (
    <>
      <Phone>
        <PhoneBar icon={RiArrowLeftLine} />
        <div className="px-3 pt-0.5 text-(length:--art-lg) font-medium">
          Sepetlerim
        </div>
      </Phone>
      <Result centered className="top-[42%]">
        {[
          ["Haftalık kahvaltılık", "18 Ara", "₺1.284,40", "₺85,65"],
          ["Menemen", "15 Ara", "₺312,50", "₺24,10"],
        ].map(([name, date, total, saving]) => (
          <Line key={name} className="min-h-12">
            <div>
              {name}
              <div className="text-(length:--art-xs) text-muted-foreground">
                {date}
              </div>
            </div>
            <div className="ml-auto text-right font-medium">
              {total}
              <div className="text-(length:--art-xs) text-emerald-300">
                {saving} tasarruf
              </div>
            </div>
            <RiMore2Fill className="size-3.5 text-muted-foreground" />
          </Line>
        ))}
      </Result>
    </>
  )
}

/* ── Parçalar ─────────────────────────────────────────────────────────────── */

/** Kaynak aşağıdan yükselir, sonuç kartı ardından gelir. */
function Rise({
  className,
  children,
}: React.PropsWithChildren<{ className?: string }>) {
  const reduceMotion = useReducedMotion()
  return (
    <motion.div
      className={className}
      initial={reduceMotion ? false : { opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: EASE_OUT_EXPO }}
    >
      {children}
    </motion.div>
  )
}

/** Alt kenardan kesilen telefon ekranı. */
function Phone({ children }: React.PropsWithChildren) {
  return (
    <Rise className="absolute inset-x-0 top-[6%] mx-auto h-full w-52 rounded-t-[calc(var(--spacing)*5.5)] bg-background shadow-[0_0_0_1px_#57453a,0_0_0_5px_#0d0906,0_16px_32px_rgb(0_0_0/0.5)]">
      {children}
    </Rise>
  )
}

function PhoneBar({
  icon: Icon,
  title,
}: {
  icon: React.ElementType
  title?: string
}) {
  return (
    <div className="flex items-center gap-2 p-2.5 pb-1.5 text-(length:--art-sm) font-medium">
      <span className="flex size-6 items-center justify-center rounded-full bg-muted">
        <Icon className="size-3" />
      </span>
      {title}
    </div>
  )
}

/** Sonuç kartı: tepsi + 4px içeride iç yüzey. */
function Result({
  title,
  side,
  centered = false,
  className,
  children,
}: React.PropsWithChildren<{
  title?: string
  side?: string
  /** Ortadaki telefonun iki yanından taşar; yoksa solda durur. */
  centered?: boolean
  className?: string
}>) {
  const reduceMotion = useReducedMotion()
  return (
    <div
      className={cn(
        "absolute",
        centered ? "inset-x-0 mx-auto w-70" : "left-[5.5%] w-50",
        className
      )}
    >
      <motion.div
        className="rounded-[calc(var(--spacing)*3.5)] bg-card-tray p-1 text-(length:--art-md)/[1.35] shadow-[0_0_0_1px_#57453a,0_16px_32px_rgb(0_0_0/0.55)]"
        initial={
          reduceMotion
            ? false
            : { opacity: 0, x: centered ? 0 : -20, y: centered ? 20 : 0 }
        }
        animate={{ opacity: 1, x: 0, y: 0 }}
        transition={{ duration: 0.5, delay: 0.18, ease: EASE_OUT_EXPO }}
      >
        {title && (
          <div className="flex items-center justify-between px-2 pt-1 pb-1.5 font-medium">
            {title}
            {side && (
              <span className="font-normal text-muted-foreground">{side}</span>
            )}
          </div>
        )}
        <div className="divide-y divide-card-divider rounded-[calc(var(--spacing)*2.5)] bg-card">
          {children}
        </div>
      </motion.div>
    </div>
  )
}

function Line({
  className,
  children,
}: React.PropsWithChildren<{ className?: string }>) {
  return (
    <div
      className={cn(
        "flex min-h-8.5 items-center gap-2 px-2.5 whitespace-nowrap",
        className
      )}
    >
      {children}
    </div>
  )
}

function Total({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-(length:--art-xs) text-muted-foreground">
        {label}
      </div>
      <div className="text-(length:--art-lg)/[1.3] font-medium">{value}</div>
    </div>
  )
}

function Saving({ children }: React.PropsWithChildren) {
  return (
    <span className="rounded-full bg-emerald-400/15 px-1.5 py-0.5 text-(length:--art-xs) font-medium text-emerald-300">
      {children}
    </span>
  )
}

/** Sırayla çubuk ve boşluk genişlikleri. */
const BARS = [
  2, 1, 1, 3, 1, 2, 2, 1, 3, 1, 1, 2, 1, 3, 2, 1, 1, 2, 3, 1, 1, 2, 1, 1, 3, 2,
  1, 2, 1, 1, 2, 3, 1,
]
const BAR_STARTS = BARS.map((_, i) =>
  BARS.slice(0, i).reduce((sum, width) => sum + width, 0)
)
const BARS_WIDTH = BARS.reduce((sum, width) => sum + width, 0)

function Barcode({ className }: { className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${BARS_WIDTH} 10`}
      preserveAspectRatio="none"
      fill="currentColor"
      className={className}
    >
      {BARS.map((width, i) =>
        i % 2 === 0 ? (
          <rect key={i} x={BAR_STARTS[i]} width={width} height={10} />
        ) : null
      )}
    </svg>
  )
}
