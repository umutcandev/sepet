"use client"

import * as React from "react"
import Image, { type ImageProps } from "next/image"

import { cn } from "@/lib/utils"

// Bekleyen görsel istek sonrası ~2–4 sn'de üretiliyor (ölçüldü); son deneme ~23. sn.
const RETRY_DELAYS_MS = [1000, 2000, 4000, 8000, 8000]
const MAX_CONCURRENT = 6
const WIDTHS = [64, 128, 256, 512] as const
const SIZED_RE = /\/(?:64|128|256|512)\.webp$/

// Tüm ürün görselleri tek kuyruktan geçer: yalnız görünürde olanlar, aynı anda
// en fazla MAX_CONCURRENT istek. Uzun listede görsel sunucusuna toplu istek gitmez.
let active = 0
const queue: (() => void)[] = []

function pump() {
  while (active < MAX_CONCURRENT && queue.length > 0) queue.shift()!()
}

function requestSlot(onGrant: () => void) {
  let state: "waiting" | "granted" | "done" = "waiting"
  const grant = () => {
    state = "granted"
    active++
    onGrant()
  }
  queue.push(grant)
  pump()
  return {
    waiting: () => state === "waiting",
    release: () => {
      if (state === "waiting") queue.splice(queue.indexOf(grant), 1)
      else if (state === "granted") {
        active--
        pump()
      }
      state = "done"
    },
  }
}

/** Görünen boyutun 2 katını karşılayan en küçük varyant (64/128/256/512). */
function sizedUrl(url: string, px: number | null): string {
  if (!px || !SIZED_RE.test(url)) return url
  const width = WIDTHS.find((w) => w >= px * 2) ?? 512
  return url.replace(SIZED_RE, `/${width}.webp`)
}

function displayPx(sizes: string | undefined, width: ImageProps["width"]) {
  if (typeof width === "number") return width
  const m = sizes?.match(/^(\d+)px$/)
  return m ? Number(m[1]) : null
}

type ProductImageProps = Omit<
  ImageProps,
  "src" | "alt" | "onLoad" | "onError" | "unoptimized" | "loading"
> & {
  url: string | null
  fallback: React.ReactNode
}

export function ProductImage(props: ProductImageProps) {
  return <RetryingImage key={props.url ?? ""} {...props} />
}

function RetryingImage({
  url,
  fallback,
  className,
  ...imageProps
}: ProductImageProps) {
  const holderRef = React.useRef<HTMLSpanElement>(null)
  const releaseRef = React.useRef<() => void>(() => {})
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined)
  const [attempt, setAttempt] = React.useState(0)
  const [phase, setPhase] = React.useState<
    "waiting" | "loading" | "loaded" | "failed"
  >("waiting")

  React.useEffect(() => () => clearTimeout(timer.current), [])

  React.useEffect(() => {
    const el = holderRef.current
    if (!el) return
    let slot: ReturnType<typeof requestSlot> | null = null
    let cancelled = false
    // Sırada beklerken görünümden çıkan görsel sıradan düşer: hızlı kaydırmada
    // ekrandakiler, geride kalanların arkasında beklemesin.
    const io = new IntersectionObserver(
      (entries) => {
        if (cancelled) return
        const visible = entries.some((e) => e.isIntersecting)
        if (visible && !slot) {
          slot = requestSlot(() => {
            io.disconnect()
            setPhase("loading")
          })
        } else if (!visible && slot?.waiting()) {
          slot.release()
          slot = null
        }
      },
      { rootMargin: "200px" }
    )
    io.observe(el)
    releaseRef.current = () => {
      slot?.release()
      slot = null
    }
    return () => {
      cancelled = true
      io.disconnect()
      slot?.release()
    }
  }, [attempt])

  if (!url || phase === "failed") return <>{fallback}</>

  const base = sizedUrl(url, displayPx(imageProps.sizes, imageProps.width))
  const src =
    attempt === 0 ? base : `${base}${base.includes("?") ? "&" : "?"}r=${attempt}`

  return (
    <>
      <span
        ref={holderRef}
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute inset-0",
          phase !== "loaded" && "animate-pulse bg-foreground/10"
        )}
      />
      {phase === "waiting" ? null : (
        <Image
          {...imageProps}
          src={src}
          alt=""
          unoptimized
          loading="eager"
          className={cn(className, phase !== "loaded" && "opacity-0")}
          onLoad={() => {
            releaseRef.current()
            setPhase("loaded")
          }}
          onError={() => {
            releaseRef.current()
            const delay = RETRY_DELAYS_MS[attempt]
            if (delay === undefined) return setPhase("failed")
            const jitter = 0.75 + Math.random() * 0.5
            timer.current = setTimeout(() => {
              setPhase("waiting")
              setAttempt(attempt + 1)
            }, delay * jitter)
          }}
        />
      )}
    </>
  )
}
