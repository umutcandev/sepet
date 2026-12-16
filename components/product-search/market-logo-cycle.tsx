"use client"

import * as React from "react"
import Image from "next/image"

const MARKETS = [
  { id: "bim", name: "BİM" },
  { id: "a101", name: "A101" },
  { id: "sok", name: "ŞOK" },
  { id: "migros", name: "Migros" },
  { id: "carrefoursa", name: "CarrefourSA" },
  { id: "tarim-kredi", name: "Tarım Kredi" },
  { id: "hakmar-express", name: "Hakmar" },
]

const STEP_MS = 2600

// Beş yuva, logolar birer kayar; liste iki kez dizili, sonda geçişsiz başa sarılır. `-me-3`: %-öteleme tam yuva adımı.
export function MarketLogoCycle() {
  const [index, setIndex] = React.useState(0)
  const [animate, setAnimate] = React.useState(true)
  // Yalnız kayan adımlarda artar; başa sarma solmayı yeniden oynatmasın.
  const [slides, setSlides] = React.useState(0)
  const paused = React.useRef(false)

  React.useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)")
    const id = setInterval(() => {
      if (reduced.matches || document.hidden || paused.current) return
      setAnimate(true)
      setSlides((s) => s + 1)
      setIndex((i) => i + 1)
    }, STEP_MS)
    return () => clearInterval(id)
  }, [])

  // Geçiş bitince başa sar; transitionend kaçsa da (arka sekme) süreyle garanti.
  React.useEffect(() => {
    if (index < MARKETS.length) return
    const id = setTimeout(() => {
      setAnimate(false)
      setIndex((i) => i % MARKETS.length)
    }, 650)
    return () => clearTimeout(id)
  }, [index])

  return (
    // p-0.5/-m-0.5: kutu dışına çizilen halka kırpılmasın; üstüne gelince durur.
    <div
      className="relative -m-0.5 max-w-81 overflow-hidden p-0.5 [--slots:5]"
      onPointerEnter={() => (paused.current = true)}
      onPointerLeave={() => (paused.current = false)}
    >
      {/* Kenar soluması kaymanın kendisiyle aynı 600ms'de oynar; key her adımda yeniden başlatır. */}
      {slides > 0 &&
        (["start-0 bg-linear-to-r", "end-0 bg-linear-to-l"] as const).map((side) => (
          <span
            key={`${side}-${slides}`}
            aria-hidden
            className={`pointer-events-none absolute inset-y-0 z-10 w-5 from-(--home-panel) to-transparent opacity-0 animate-[logo-edge-fade_600ms_linear] ${side}`}
          />
        ))}
      <ul
        aria-label="Fiyatları karşılaştırılan marketler"
        className="-me-3 flex"
        style={{
          transform: `translateX(calc(${-index} * 100% / var(--slots)))`,
          transition: animate ? "transform 600ms cubic-bezier(0.22, 1, 0.36, 1)" : "none",
        }}
      >
        {[0, 1].map((copy) =>
          MARKETS.map((market) => (
            <li
              key={`${copy}-${market.id}`}
              aria-hidden={copy === 1 || undefined}
              className="shrink-0 basis-[calc(100%/var(--slots))] pe-3"
            >
              <Image
                src={`/market-logos/${market.id}.webp`}
                alt={copy === 0 ? market.name : ""}
                width={128}
                height={128}
                className="aspect-square w-full rounded-full bg-white object-contain ring-1 ring-foreground/10"
              />
            </li>
          ))
        )}
      </ul>
    </div>
  )
}
