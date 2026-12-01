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

// YÜKSEKLİK HER LOGODA AYRI. Wordmark'ların en/boy oranı 1,5 (ŞOK) ile 7,6
// (CarrefourSA) arasında değişiyor; hepsine aynı `h-6` verilince Carrefour
// ŞOK'un beş katı genişliğe yayılıp kutuyu eziyordu. Değerler eşit MÜREKKEP
// ALANINA göre seçildi (h ≈ 44 / √oran) — kutuların hepsi aynı görsel ağırlıkta
// okunuyor. Oran değişirse (yeni logo, yeni viewBox) yükseklik de yeniden
// hesaplanmalı.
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
/** Parmak çekildikten sonra otomatik ilerlemenin geri gelmesi için beklenen süre. */
const RESUME_MS = 4500

/**
 * Ray, listeyi İKİ kez basıp yatay kaydırma konumunu bir kopya boyu
 * (`period`) modunda tutar: iki kopya birebir aynı olduğu için konumu bir
 * periyot kaydırmak ekranda hiçbir şeyi değiştirmez, döngü dikişsiz görünür.
 *
 * Eşikler ASİMETRİK. Sağa doğru sarma otomatik ilerlemenin hemen öncesinde
 * `period`ta yapılıyor (ilerleme hep ilk kopyanın içinde kalsın diye), sola
 * doğru sarma ise ancak kullanıcı başa dayandığında (`scrollLeft ≈ 0`)
 * tetikleniyor ve konumu bir periyot ileri atıyor. Tek eşik kullanılsaydı iki
 * sarma birbirini tetikleyip titrerdi.
 *
 * Gizli (display: none) ya da taşmayan bir rayda hiçbir şey yapmaz.
 */
function useLoopingAutoScroll(
  ref: React.RefObject<HTMLUListElement | null>,
  count: number
) {
  React.useEffect(() => {
    const el = ref.current
    if (!el) return

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")

    // Kutu genişliği breakpoint'e ve yazı tipine göre değişiyor, sabitlenemez;
    // her seferinde ölçülüyor.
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
      // Sarma İLERLEMEDEN önce ve anlık: `scrollTo` yumuşak animasyonunun
      // ortasında konumu değiştirmek animasyonu kesip zıplama yaratıyor.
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
    // Sekme arkadayken ilerlemek anlamsız: geri dönüldüğünde ray, birikmiş
    // adımları tek karede atlamış gibi görünür.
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

/** Geniş düzende üst satırda sabit duran logo sayısı; kalanlar alt satırda kayar. */
const FIXED = 3

// Yatay ray: snap'li kaydırma, çubuk gizli. `display` çağrı yerinde verilir.
//
// Ray TAŞMAZ: sol ve sağ kenarı üstteki metin paneliyle birebir aynı hizada.
// Kaydırılabilirliği kenardan sızan bir kutuya değil, rayın kendi otomatik
// ilerlemesine bırakıyoruz.
//
// PADDING/NEGATİF MARGİN PAYI YOK, bilinçli. Gölgeye yer açmak için kırpma
// kutusunu dışarı itmiştik; o pay komşu kutuların köşelerini de görünür kılıp
// iki uçta tırnak gibi dilimler bırakıyordu. Kutular artık dışarı hiçbir şey
// boyamıyor (gölge yok, kenar Lisse'in clip-path'i içinde), dolayısıyla kırpma
// kutusu tam hizada durabiliyor: ne kesik kenar ne sızan komşu.
const RAIL =
  "snap-x snap-mandatory [scrollbar-width:none] gap-[3px] overflow-x-auto [&::-webkit-scrollbar]:hidden"

export function MarketLogoTrack() {
  const mobileRef = React.useRef<HTMLUListElement>(null)
  const rowRef = React.useRef<HTMLUListElement>(null)
  useLoopingAutoScroll(mobileRef, MARKETS.length)
  useLoopingAutoScroll(rowRef, MARKETS.length - FIXED)

  return (
    // İki düzen. Mobilde bütün marketler tek rayda, iki kutu görünür. Geniş
    // kapta üst satır sabit üç kutu, alt satır aynı genişlikte kutularla kayan
    // bir ray: market sayısı arttıkça mozaik uzamıyor, iki satır kalıyor ve
    // son satırda tek başına kalan kutu olmuyor.
    //
    // Kutular 4:3. Referanstaki mozaik karelerden kuruluydu ama orada 5 kolon
    // var; bizde 3 kolonda kare kutu 242px'e şişip bloğu 480px'e çıkarıyordu.
    // 4:3, kareye en yakın oran olarak bloğu referansın toplam yüksekliğinde
    // (~370px) tutuyor.
    <div className="grid gap-[3px]">
      <ul ref={mobileRef} className={`flex ${RAIL} @lg/markets:hidden`}>
        {/* İki kutu kabı TAM doldurur: `calc(50% - 1.5px)` aradaki 3px'lik
            boşluğun yarısını düşüyor, böylece rayın iki ucu üstteki panelin
            kenarlarıyla çakışıyor. */}
        <Loop markets={MARKETS} visible={2} width="w-[calc(50%-1.5px)]" />
      </ul>
      <ul className="hidden grid-cols-3 gap-[3px] @lg/markets:grid">
        {MARKETS.slice(0, FIXED).map((market) => (
          <Tile key={market.name} market={market} />
        ))}
      </ul>
      <ul ref={rowRef} className={`hidden ${RAIL} @lg/markets:flex`}>
        {/* Üç kutu, üst satırdaki kolonlarla aynı genişlikte. */}
        <Loop
          markets={MARKETS.slice(FIXED)}
          visible={3}
          width="w-[calc((100%-6px)/3)]"
        />
      </ul>
    </div>
  )
}

/**
 * Döngü için liste iki kez basılır; ikinci kopya ekran okuyucudan gizli. Ray
 * zaten sığıyorsa tek kopya yeter (taşmayan rayda döngü yok).
 */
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
    // `grid` — `effects` sarmalayıcısı `ul`nin doğrudan çocuğu olamayacağı için
    // yüzey içerideki `Squircle`da.
    <li aria-hidden={hidden || undefined} className={`grid ${className}`}>
      {/* Kart dili metin paneliyle BİREBİR: `radius="xl"` + `effects` +
          `border border-hairline`, gölge yok.

          KENAR ARTIK DARK'TA DA VAR. Eskiden `border-border` idi ve dark'ta
          `--border` (#2D2218) bu kutunun kendi zeminiyle (`dark:bg-muted`,
          yine #2D2218) birebir aynı renkti: kutular gecede kenarsız duruyor,
          yanındaki panel ise (`dark:bg-card`) kenarını koruyordu. `--hairline`
          dark'ta alfa olduğu için farkını hangi zeminde durursa dursun aynı
          tutuyor.

          `bg-clip-padding` ŞART: zemin varsayılan olarak `border-box`a kadar
          boyanıyor, Lisse'in SVG'ye taşıdığı kenar ise squircle yolunun
          üstünde duruyor. Köşelerde eğrilik en yüksekken zemin o çizginin
          dışına yarım piksel taşıp kutunun köşesini kenardan ayrık
          gösteriyordu. `padding-box` zemini içeri çekiyor, dış sınırı tek
          çizen SVG kalıyor. Dokunmatikte `border-box`: Lisse yok, kenar CSS
          (bkz. home-markets-section.tsx'teki panel).

          Zemin tek token (`--home-tile`), panelin bir tık AÇIĞI. Eskiden
          light'ta `--card` (#FFFBF5) yani kâğıt beyazıydı; sıcak krem bir
          bandın ortasında beyaz dikdörtgenler olarak okunuyordu. */}
      <Squircle
        radius="xl"
        effects
        className="flex aspect-[4/3] items-center justify-center border border-hairline bg-[var(--home-tile)] bg-clip-padding p-4 @lg/markets:p-6 pointer-coarse:bg-clip-border"
      >
        {/* Wordmark'lar `currentColor`: renk `text-primary` — eski şeritteki
            canlı marka tonu, iki temada da (gündüz koyu kahve, gece amber)
            kart zemininde rahat okunuyor.

            `max-w-full` emniyet kemeri: dar ekranda en geniş wordmark
            (CarrefourSA) kutuyu taşırsa SVG kendi `preserveAspectRatio`su ile
            küçülür, ezilmez. */}
        <Logo className={`${size} w-auto max-w-full text-primary`} />
      </Squircle>
    </li>
  )
}
