"use client"

import * as React from "react"
import {
  Warp,
  isPaperShaderElement,
  type PaperShaderElement,
} from "@paper-design/shaders-react"
import { useReducedMotion } from "motion/react"

import {
  HANDOFF_MS,
  MIN_PIXEL_RATIO,
  WEBGL_CONTEXT,
  staticBackdrop,
} from "@/components/home/hero-shader"
import { useDocumentTheme } from "@/hooks/use-document-theme"
import { searchBackdrop, useSearchBackdropMode } from "@/lib/stores/search-backdrop"
import { cn } from "@/lib/utils"

// Ana sayfanın mermerinden ayrışsın diye ters yönde akan, geniş ve yumuşak şeritler.
const GEOMETRY = {
  shape: "stripes",
  shapeScale: 0.2,
  proportion: 0.45,
  softness: 1,
  distortion: 0.15,
  swirl: 0.45,
  swirlIterations: 5,
  rotation: -18,
  fit: "cover",
  worldWidth: 884,
  worldHeight: 502,
  scale: 1.1,
} as const

// Ana sayfa paleti şeritte göz yoruyordu, fazla kısınca da hiç seçilmiyordu: arası.
const LIGHT = { colors: ["#FFF8F0", "#F8E4C8", "#ECC99C"] } as const
const DARK = { colors: ["#1A130E", "#2F1F14", "#4B3120"] } as const
const LIGHT_BACKDROP = staticBackdrop(LIGHT.colors)
const DARK_BACKDROP = staticBackdrop(DARK.colors)

const IDLE_SPEED = 2.5
// Sonuç ekranında donmuyor, yavaşlıyor; yalnız zemin görünmez olunca durur.
const SETTLED_SPEED = 0.8
const BOOST = 9
const KEY_IMPULSE = 0.35
const LOADING_FLOOR = 0.6
const DECAY = 0.94
const EASE = 0.08

const MAX_PIXEL_COUNT = 1920 * 1080

// Aramaya tepki veren zemin: hız ShaderMount'a doğrudan yazılır, yerleşim HomeHeroBackdrop'unki.
export function SearchBackdrop({
  covered = false,
  offscreen = false,
}: {
  covered?: boolean
  offscreen?: boolean
}) {
  const mode = useSearchBackdropMode()
  const theme = useDocumentTheme()
  const reduceMotion = useReducedMotion()
  const rootRef = React.useRef<HTMLDivElement>(null)
  const hostRef = React.useRef<HTMLDivElement>(null)
  const mountRef = React.useRef<PaperShaderElement["paperShaderMount"] | null>(null)
  const [canvasLive, setCanvasLive] = React.useState(false)
  // Sonuç ekranında kaydırınca zemin görünmez olur; o an çizim durur.
  const [inView, setInView] = React.useState(true)
  const themeReady = theme !== null
  const palette = theme === "dark" ? DARK : LIGHT

  const energy = React.useRef(0)
  const speed = React.useRef(0)
  const resting = React.useRef(false)
  const settled = React.useRef(false)
  const loading = React.useRef(false)
  const frame = React.useRef(0)

  const kick = React.useCallback(() => {
    if (frame.current || reduceMotion) return
    const step = () => {
      const mount = mountRef.current
      if (!mount) {
        frame.current = 0
        return
      }
      energy.current = Math.max(loading.current ? LOADING_FLOOR : 0, energy.current * DECAY)
      const base = resting.current ? 0 : settled.current ? SETTLED_SPEED : IDLE_SPEED
      const target = base + energy.current * BOOST
      speed.current += (target - speed.current) * EASE
      const done = Math.abs(target - speed.current) < 0.02 && energy.current < 0.01
      if (done) speed.current = target < 0.02 ? 0 : target
      mount.setSpeed(speed.current)
      frame.current = done ? 0 : requestAnimationFrame(step)
    }
    frame.current = requestAnimationFrame(step)
  }, [reduceMotion])

  React.useEffect(() => {
    resting.current = covered || offscreen || !inView
    settled.current = mode === "settled"
    loading.current = mode === "loading" && !covered
    kick()
  }, [mode, covered, offscreen, inView, kick])

  React.useEffect(() => {
    const el = rootRef.current
    if (!el) return
    const observer = new IntersectionObserver(([entry]) => setInView(entry?.isIntersecting ?? true))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  React.useEffect(() => () => cancelAnimationFrame(frame.current), [])

  React.useEffect(() => {
    if (reduceMotion) return
    return searchBackdrop.onStir(() => {
      energy.current = Math.min(1, energy.current + KEY_IMPULSE)
      kick()
    })
  }, [kick, reduceMotion])

  React.useEffect(() => {
    if (!themeReady) return
    const host = hostRef.current
    if (!host) return
    let raf = 0
    const attach = () => {
      const el = host.querySelector<HTMLElement>("[data-paper-shader]")
      if (!el || !isPaperShaderElement(el) || !el.paperShaderMount) return false
      mountRef.current = el.paperShaderMount
      speed.current = IDLE_SPEED
      kick()
      raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(() => setCanvasLive(true))
      })
      return true
    }
    if (attach()) return () => cancelAnimationFrame(raf)
    const observer = new MutationObserver(() => {
      if (attach()) observer.disconnect()
    })
    observer.observe(host, {
      subtree: true,
      attributes: true,
      attributeFilter: ["data-paper-shader"],
    })
    return () => {
      observer.disconnect()
      cancelAnimationFrame(raf)
      mountRef.current = null
    }
  }, [themeReady, kick])

  return (
    <div
      ref={rootRef}
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 z-0 h-[var(--hero-vh,100svh)] overflow-hidden"
      style={offscreen ? { visibility: "hidden" } : undefined}
    >
      <div className="absolute inset-0 dark:hidden" style={{ background: LIGHT_BACKDROP }} />
      <div className="absolute inset-0 hidden dark:block" style={{ background: DARK_BACKDROP }} />

      {themeReady ? (
        <div
          ref={hostRef}
          className="absolute inset-0"
          style={{
            opacity: canvasLive ? 1 : 0,
            transition: `opacity ${reduceMotion ? 0 : HANDOFF_MS}ms ease-out`,
          }}
        >
          <Warp
            {...GEOMETRY}
            colors={[...palette.colors]}
            // Prop sabit: değişirse kütüphane setSpeed ile döngünün hızını ezer.
            speed={reduceMotion ? 0 : IDLE_SPEED}
            minPixelRatio={MIN_PIXEL_RATIO}
            maxPixelCount={MAX_PIXEL_COUNT}
            webGlContextAttributes={WEBGL_CONTEXT}
            style={{ width: "100%", height: "100%" }}
          />
        </div>
      ) : null}

      {/* Sonuçlarda örtü yerinde belirir, shader üstte soluk bir bant kalır; tepesi metin kontrastı için yarı örtülü. */}
      <div
        className={cn(
          "absolute inset-0 transition-opacity duration-700 ease-out motion-reduce:transition-none",
          mode === "settled" ? "opacity-100" : "opacity-0"
        )}
        style={{
          background:
            "linear-gradient(to bottom, color-mix(in srgb, var(--background) 45%, transparent), var(--background) 15rem)",
        }}
      />
      <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-background/0 to-background md:hidden" />
    </div>
  )
}
