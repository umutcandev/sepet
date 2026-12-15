import type { SVGProps } from "react"
import Image from "next/image"

import {
  FeaturesSection,
  MARKET_LOGOS,
  UNIT_R,
  logoSize,
  type Feature,
  type Market,
} from "@/components/home/home-features-section"

/* ── iPhone ───────────────────────────────────────────────────────────────── */

function PhoneArt() {
  return (
    // Telefon kartın dibinden taşar, kart keser. Tema başına tek görsel: gizli olan
    // `loading="lazy"` + display:none olduğu için hiç indirilmez.
    <div className="absolute top-5 left-1/2 w-[13.5rem] -translate-x-1/2 @md:top-5 @md:right-5 @md:left-auto @md:translate-x-0">
      <Image
        src="/product-search/phone-light.webp"
        alt=""
        width={720}
        height={1478}
        sizes="216px"
        className="h-auto w-full dark:hidden"
      />
      <Image
        src="/product-search/phone-dark.webp"
        alt=""
        width={720}
        height={1478}
        sizes="216px"
        className="hidden h-auto w-full dark:block"
      />
    </div>
  )
}

/* ── İstanbul ─────────────────────────────────────────────────────────────── */

const MAP_W = 672
const MAP_H = 440
// Eşdikdörtgen izdüşüm, cos(41°) ile düzeltilmiş: boylam 340 px/°, enlem 450 px/°.
// Kadraj Boğaz'a yakın; batı ilçeleri kartın dışında ya da metin rampasında kalır.
const px = ([lon, lat]: readonly [number, number]) =>
  [12 + (lon - 27.97) * 340, 6 + (41.58 - lat) * 450] as const

// Kaba silüet; Boğaz ayrımı nokta ızgarasında okunsun diye biraz geniş tutuldu.
const EUROPE = [
  [27.97, 41.08], [28.2, 41.07], [28.45, 41.02], [28.65, 40.99], [28.85, 40.97],
  [28.98, 41.0], [29.02, 41.03], [29.03, 41.08], [29.04, 41.14], [29.06, 41.2],
  [29.08, 41.235], [28.95, 41.27], [28.75, 41.31], [28.55, 41.38], [28.35, 41.47],
  [28.15, 41.55], [27.97, 41.52],
] as const
// Kara il sınırında bitmiyor: Asya yakası doğuya ve Tuzla'dan güneye kesintisiz sürüp
// kartın sağ altını dolduruyor (körfez şeridi kartın tam dibine düşüp boşluk bırakıyordu).
const ASIA = [
  [29.03, 40.99], [29.07, 41.03], [29.08, 41.08], [29.09, 41.14], [29.11, 41.2],
  [29.13, 41.225], [29.3, 41.2], [29.5, 41.19], [29.7, 41.16], [29.9, 41.14],
  [30.1, 41.15], [30.1, 40.45], [29.45, 40.45], [29.42, 40.62], [29.36, 40.72],
  [29.33, 40.8], [29.28, 40.84], [29.18, 40.9], [29.1, 40.95],
] as const
const RINGS = [EUROPE, ASIA].map((ring) => ring.map(px))

const inside = (x: number, y: number) =>
  RINGS.some((ring) => {
    let hit = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]
      const [xj, yj] = ring[j]
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit
    }
    return hit
  })

const edgeDistance = (x: number, y: number) =>
  Math.min(
    ...RINGS.flatMap((ring) =>
      ring.map(([ax, ay], i) => {
        const [bx, by] = ring[(i + 1) % ring.length]
        const dx = bx - ax
        const dy = by - ay
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
        return Math.hypot(x - ax - t * dx, y - ay - t * dy)
      })
    )
  )

// Silüeti noktalar çizer: yalnız karadaki noktalar, kıyıda küçülür; boyut başına tek <path> (`h0` + yuvarlak uç).
const DOT_STEP = 6
const DOT_SIZES = [1.1, 1.7, 2.3] as const
const DOTS = (() => {
  const paths = DOT_SIZES.map(() => [] as string[])
  for (let y = 130; y <= MAP_H; y += DOT_STEP) {
    for (let x = 70; x <= 580; x += DOT_STEP) {
      if (!inside(x, y)) continue
      const d = edgeDistance(x, y)
      paths[d < 3 ? 0 : d < 7 ? 1 : 2].push(`M${x} ${y}h0`)
    }
  }
  return paths.map((p) => p.join(""))
})()

function MapDots(props: SVGProps<SVGGElement>) {
  return (
    <g fill="none" stroke="currentColor" strokeLinecap="round" {...props}>
      {DOTS.map((d, i) => (
        <path key={i} d={d} strokeWidth={DOT_SIZES[i]} />
      ))}
    </g>
  )
}

const [USER_X, USER_Y] = px([29.15, 41.02])
const PIN_R = 15
const PINS: { market: Market; at: readonly [number, number]; arc?: boolean }[] = [
  { market: "migros", at: [28.98, 41.08], arc: true },
  { market: "bim", at: [28.8, 41.03], arc: true },
  { market: "carrefoursa", at: [28.62, 41.03] },
  { market: "hakmar-express", at: [28.85, 41.17], arc: true },
  { market: "sok", at: [29.27, 40.9] },
  { market: "tarim-kredi", at: [29.45, 41.0], arc: true },
]
// En yakın şube pin yerine hap: logo + mesafe.
const NEAREST = { market: "a101" as Market, at: px([29.3, 41.09]), label: "1,2 km" }
const PILL_H = 30
const PILL_W = 86

// Konumdan pine yükselen yay: kontrol noktası mesafeyle orantılı yukarıda.
const arc = (x: number, y: number) => {
  const mx = (USER_X + x) / 2
  const my = (USER_Y + y) / 2 - Math.hypot(x - USER_X, y - USER_Y) * 0.45
  return `M${USER_X.toFixed(1)} ${USER_Y.toFixed(1)}Q${mx.toFixed(1)} ${my.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`
}

function MapArt() {
  return (
    // Yalnız metnin durduğu sol alt köşe zemine erir; harita kartın tamamına yayılır.
    <div className="absolute inset-0 mask-radial-[80%_90%] mask-radial-from-transparent mask-radial-from-35% mask-radial-to-black mask-radial-to-100% mask-radial-at-bottom-left @max-md:mask-b-from-40% @max-md:mask-b-to-75%">
      <svg
        width={MAP_W}
        height={MAP_H}
        viewBox={`0 0 ${MAP_W} ${MAP_H}`}
        className="absolute -top-36 -right-26 [--bubble-edge:color-mix(in_oklab,var(--card)_85%,var(--foreground))] [--bubble:color-mix(in_oklab,var(--card)_92%,var(--primary))] [--map-dot:color-mix(in_oklab,var(--card)_68%,var(--foreground))]"
      >
        <defs>
          <radialGradient id="map-heat-falloff" cx={USER_X} cy={USER_Y} r="190" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="white" stopOpacity="1" />
            <stop offset="1" stopColor="white" stopOpacity="0" />
          </radialGradient>
          <MapDots id="map-dots" />
          <mask id="map-heat-mask">
            <rect width={MAP_W} height={MAP_H} fill="url(#map-heat-falloff)" />
          </mask>
          {[...PINS.map((p) => p.market), NEAREST.market].map((market) => {
            const { Logo, ratio, scale } = MARKET_LOGOS[market]
            const { w, h } = logoSize(ratio, scale)
            return (
              <g key={market} id={`map-pin-${market}`}>
                <circle r={UNIT_R} className="fill-(--bubble)" />
                <circle r={UNIT_R - 0.5} vectorEffect="non-scaling-stroke" className="fill-none stroke-(--bubble-edge)" />
                <Logo x={-w / 2} y={-h / 2} width={w} height={h} className="text-primary" />
              </g>
            )
          })}
        </defs>

        {/* Noktalar bir kez tanımlı, iki katman `<use>` ile: renk use'tan miras. */}
        <use href="#map-dots" className="text-(--map-dot)" />
        <use href="#map-dots" className="text-primary" mask="url(#map-heat-mask)" />

        {PINS.filter((p) => p.arc).map((p) => {
          const [x, y] = px(p.at)
          return (
            <path
              key={p.market}
              d={arc(x, y)}
              className="fill-none stroke-primary/60 [stroke-dasharray:3_4] motion-safe:animate-[map-arc-dash_1.4s_linear_infinite]"
              strokeWidth="1.25"
              strokeLinecap="round"
            />
          )
        })}

        {PINS.map((p) => {
          const [x, y] = px(p.at)
          return (
            <use
              key={p.market}
              href={`#map-pin-${p.market}`}
              transform={`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${PIN_R / UNIT_R})`}
            />
          )
        })}

        <g transform={`translate(${(NEAREST.at[0] - PILL_H / 2).toFixed(1)} ${(NEAREST.at[1] - PILL_H / 2).toFixed(1)})`}>
          <rect
            x="0.5"
            y="0.5"
            width={PILL_W - 1}
            height={PILL_H - 1}
            rx={PILL_H / 2 - 0.5}
            className="fill-card stroke-(--bubble-edge)"
          />
          <use
            href={`#map-pin-${NEAREST.market}`}
            transform={`translate(${PILL_H / 2} ${PILL_H / 2}) scale(${12 / UNIT_R})`}
          />
          <text
            x={PILL_W - 12}
            y={PILL_H / 2}
            textAnchor="end"
            dominantBaseline="central"
            className="fill-foreground/85 text-xs font-medium tabular-nums"
          >
            {NEAREST.label}
          </text>
        </g>

        <circle
          cx={USER_X}
          cy={USER_Y}
          r="9"
          className="origin-center fill-primary/25 [transform-box:fill-box] motion-safe:animate-ping"
        />
        <circle cx={USER_X} cy={USER_Y} r="5" className="fill-primary stroke-card" strokeWidth="2" />
      </svg>
    </div>
  )
}

/* ── Bölüm ────────────────────────────────────────────────────────────────── */

const FEATURES: Feature[] = [
  {
    title: "Rafta karşılaştır",
    description: "Markette dururken ürünü ara, nerede daha ucuz olduğunu gör.",
    art: <PhoneArt />,
    textWidth: "@md:max-w-[17rem]",
  },
  {
    title: "Yakınındaki marketler",
    description: "Konumunu seç, sana en yakın şubelerin fiyatları öne çıksın.",
    art: <MapArt />,
    textWidth: "@md:max-w-[17rem]",
  },
]

export function SearchFeaturesSection() {
  return (
    <FeaturesSection
      title="Aramadan Fazlası"
      features={FEATURES}
      className="pb-14"
    />
  )
}
