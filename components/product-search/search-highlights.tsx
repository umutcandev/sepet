import {
  RiBarcodeLine,
  RiFilter3Line,
  RiKeyboardLine,
  RiPriceTag3Line,
} from "@remixicon/react"

import { AnimateEnter } from "@/components/motion/animate-enter"
import { MarketLogoCycle } from "@/components/product-search/market-logo-cycle"
import { Squircle } from "@/components/ui/squircle"
import { HOME_ENTER } from "@/lib/motion"

const HIGHLIGHTS = [
  {
    icon: RiBarcodeLine,
    title: "Barkodu okut",
    description: "Ambalajdaki barkodu kameraya tut, ürün hemen listelensin.",
  },
  {
    icon: RiKeyboardLine,
    title: "Yazmaya başla",
    description: "Birkaç harf yeter, eşleşen ürünler sen yazarken listelenir.",
  },
  {
    icon: RiPriceTag3Line,
    title: "Fiyatları yan yana gör",
    description: "Bir ürünün yedi marketteki fiyatını tek bakışta karşılaştır.",
  },
  {
    icon: RiFilter3Line,
    title: "Sırala ve süz",
    description: "Sonuçları fiyata göre diz, kategoriye göre ayıkla.",
  },
]

// Bölmeler kenarlıkla: 1px'lik grid boşluğu kesirli konumlarda iki piksele yayılıp kalın görünüyordu.
const DIVIDER = "border-foreground/10"

// Kart dili ana sayfanın market paneliyle aynı; açılışta da o bölümle aynı adımda girer.
export function SearchHighlights() {
  return (
    <div className="@container/hl mx-auto w-full max-w-5xl px-4 pt-3 text-foreground md:pt-5">
      <AnimateEnter delay={HOME_ENTER.markets}>
        <Squircle
          as="section"
          radius="xl"
          effects
          className="border border-hairline bg-[var(--home-panel)] bg-clip-padding pointer-coarse:bg-clip-border"
        >
          <div className="grid grid-cols-1 @4xl/hl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div
              className={`flex min-w-0 flex-col gap-6 border-b p-6 @md/hl:p-7 @4xl/hl:justify-between @4xl/hl:gap-8 @4xl/hl:border-r @4xl/hl:border-b-0 ${DIVIDER}`}
            >
              <div>
                <h2 className="text-2xl font-medium tracking-tight text-balance">
                  Evden Çıkmadan Karşılaştır
                </h2>
                <p className="mt-3 max-w-xs text-sm leading-6 text-pretty text-muted-foreground">
                  Ürünü adıyla, markasıyla ya da barkoduyla ara. Yedi zincir
                  marketin güncel fiyatı tek listede gelsin.
                </p>
              </div>
              <MarketLogoCycle />
            </div>

            <div className="grid grid-cols-1 @xl/hl:grid-cols-2">
              {HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
                <div
                  key={title}
                  className={`border-b p-6 last:border-b-0 @md/hl:p-7 @xl/hl:odd:border-r @xl/hl:nth-[n+3]:border-b-0 ${DIVIDER}`}
                >
                  {/* Mobilde ikon yok: hücreler alt alta dizilince başlık tek başına yetiyor. */}
                  <Icon aria-hidden className="hidden size-5 text-foreground/80 @md/hl:block" />
                  <h3 className="text-lg font-medium tracking-tight @md/hl:mt-6">{title}</h3>
                  <p className="mt-1 text-sm leading-6 text-pretty text-muted-foreground @md/hl:mt-2">
                    {description}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </Squircle>
      </AnimateEnter>
    </div>
  )
}
