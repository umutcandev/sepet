"use client"

import * as React from "react"
import { RiQuestionAnswerLine } from "@remixicon/react"
import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
} from "motion/react"
import { useStickToBottomContext } from "use-stick-to-bottom"

import { EASE_OUT_SOFT } from "@/lib/motion"
import { cn } from "@/lib/utils"

const THRESHOLD = 76
const MAX_PULL = 170
const RESISTANCE = 0.85
const LOCK_DISTANCE = 6
const BOTTOM_EPSILON = 2
const RECENT_SCROLL_MS = 350
const ARMED_HOLD_MS = 120
const IGNORE_SELECTOR =
  ".maplibregl-map, input, textarea, select, [contenteditable='true'], [data-pull-ignore]"

function rubberBand(distance: number): number {
  if (distance <= 0) return 0
  return MAX_PULL * (1 - 1 / ((distance * RESISTANCE) / MAX_PULL + 1))
}

function fingerDistance(pull: number): number {
  if (pull <= 0) return 0
  const clamped = Math.min(pull, MAX_PULL - 1)
  return (MAX_PULL * (1 / (1 - clamped / MAX_PULL) - 1)) / RESISTANCE
}

function isAtBottom(el: HTMLElement): boolean {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_EPSILON
}

function isZoomed(): boolean {
  return (window.visualViewport?.scale ?? 1) > 1.01
}

type Gesture = {
  startX: number
  startY: number
  pulling: boolean | null
}

export const PullToNewChat = React.memo(function PullToNewChat({
  disabled = false,
  onTrigger,
}: {
  disabled?: boolean
  onTrigger: () => void
}) {
  const { scrollRef, contentRef } = useStickToBottomContext()
  const reducedMotion = useReducedMotion()
  const pull = useMotionValue(0)
  const progress = useTransform(pull, [0, THRESHOLD], [0, 1], { clamp: true })
  const [armed, setArmed] = React.useState(false)
  const [committing, setCommitting] = React.useState(false)

  const restGapRef = React.useRef(0)
  const indicatorY = useTransform(
    pull,
    (v) => (THRESHOLD - v - restGapRef.current) / 2
  )
  const indicatorOpacity = useTransform(progress, [0.15, 0.6], [0, 1])
  const ringOpacity = useTransform(progress, [0, 0.05], [0, 1])

  const onTriggerRef = React.useRef(onTrigger)
  const reducedMotionRef = React.useRef(reducedMotion)
  const armedAtRef = React.useRef<number | null>(null)
  const committingRef = React.useRef(false)
  React.useEffect(() => {
    onTriggerRef.current = onTrigger
    reducedMotionRef.current = reducedMotion
  })

  useMotionValueEvent(pull, "change", (v) => {
    const el = scrollRef.current
    if (el) el.style.transform = v > 0.5 ? `translate3d(0, ${-v}px, 0)` : ""
    if (committingRef.current) return
    const nextArmed = v >= THRESHOLD
    if (nextArmed !== (armedAtRef.current !== null)) {
      armedAtRef.current = nextArmed ? performance.now() : null
      setArmed(nextArmed)
    }
  })

  React.useEffect(() => {
    const el = scrollRef.current
    if (!el || disabled) return

    let gesture: Gesture | null = null
    let release: ReturnType<typeof animate> | null = null
    let lastScrollAt = 0

    const settle = () => {
      release?.stop()
      if (reducedMotionRef.current) {
        pull.jump(0)
        return
      }
      release = animate(pull, 0, { duration: 0.32, ease: EASE_OUT_SOFT })
    }

    const onScroll = () => {
      lastScrollAt = performance.now()
    }

    const onTouchStart = (e: TouchEvent) => {
      gesture = null
      if (committingRef.current) return
      if (e.touches.length !== 1) {
        if (pull.get() > 0) settle()
        return
      }
      const target = e.target as Element | null
      if (target?.closest(IGNORE_SELECTOR) || isZoomed()) return
      const t = e.touches[0]
      gesture = { startX: t.clientX, startY: t.clientY, pulling: null }
    }

    const onTouchMove = (e: TouchEvent) => {
      if (!gesture || e.touches.length !== 1) return
      const t = e.touches[0]

      if (gesture.pulling === null) {
        const dx = t.clientX - gesture.startX
        const dy = gesture.startY - t.clientY
        if (Math.abs(dx) < LOCK_DISTANCE && Math.abs(dy) < LOCK_DISTANCE) {
          return
        }
        gesture.pulling =
          dy > 0 &&
          dy > Math.abs(dx) &&
          e.cancelable &&
          isAtBottom(el) &&
          performance.now() - lastScrollAt > RECENT_SCROLL_MS
        if (!gesture.pulling) return
        e.preventDefault()
        release?.stop()
        gesture.startY = t.clientY + fingerDistance(pull.get())
        return
      }
      if (!gesture.pulling) return

      if (e.cancelable) e.preventDefault()
      pull.set(rubberBand(gesture.startY - t.clientY))
    }

    const onTouchEnd = () => {
      const g = gesture
      gesture = null
      const armedAt = armedAtRef.current
      if (
        g?.pulling &&
        armedAt !== null &&
        performance.now() - armedAt >= ARMED_HOLD_MS
      ) {
        committingRef.current = true
        setCommitting(true)
        release?.stop()
        pull.jump(THRESHOLD)
        onTriggerRef.current()
        return
      }
      if (pull.get() > 0) settle()
    }

    const onTouchCancel = () => {
      gesture = null
      if (pull.get() > 0) settle()
    }

    el.addEventListener("scroll", onScroll, { passive: true })
    el.addEventListener("touchstart", onTouchStart, { passive: true })
    el.addEventListener("touchmove", onTouchMove, { passive: false })
    el.addEventListener("touchend", onTouchEnd, { passive: true })
    el.addEventListener("touchcancel", onTouchCancel, { passive: true })
    return () => {
      el.removeEventListener("scroll", onScroll)
      el.removeEventListener("touchstart", onTouchStart)
      el.removeEventListener("touchmove", onTouchMove)
      el.removeEventListener("touchend", onTouchEnd)
      el.removeEventListener("touchcancel", onTouchCancel)
      if (!committingRef.current && pull.get() > 0) settle()
    }
  }, [scrollRef, pull, disabled])

  React.useEffect(() => {
    const content = contentRef.current
    if (!content) return
    restGapRef.current =
      parseFloat(getComputedStyle(content).paddingBottom) || 0
  }, [contentRef])

  React.useEffect(() => {
    const el = scrollRef.current
    return () => {
      if (el) el.style.transform = ""
    }
  }, [scrollRef])

  React.useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (!e.persisted) return
      committingRef.current = false
      armedAtRef.current = null
      setCommitting(false)
      setArmed(false)
      pull.jump(0)
    }
    window.addEventListener("pageshow", onPageShow)
    return () => window.removeEventListener("pageshow", onPageShow)
  }, [pull])

  const filled = armed || committing

  return (
    <motion.div
      aria-hidden
      style={{ y: indicatorY, opacity: indicatorOpacity, height: THRESHOLD }}
      className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-center justify-center gap-2"
    >
      <div className="relative flex size-9 items-center justify-center">
        <motion.svg
          viewBox="0 0 36 36"
          className="absolute inset-0 size-full -rotate-90"
          style={{ opacity: ringOpacity }}
        >
          <motion.circle
            cx="18"
            cy="18"
            r="16.5"
            fill="none"
            strokeWidth="2.5"
            strokeLinecap="round"
            className="stroke-primary"
            style={{ pathLength: progress }}
          />
        </motion.svg>
        <motion.div
          initial={false}
          animate={
            filled ? { scale: 1, opacity: 1 } : { scale: 0.4, opacity: 0 }
          }
          transition={
            reducedMotion
              ? { duration: 0 }
              : { type: "spring", stiffness: 520, damping: 28 }
          }
          className="absolute inset-0 rounded-full bg-primary"
        />
        <RiQuestionAnswerLine
          className={cn(
            "relative size-4 transition-colors duration-200",
            filled ? "text-primary-foreground" : "text-muted-foreground"
          )}
        />
      </div>
      <span className="text-xs font-medium text-muted-foreground">
        {filled ? "Yeni sohbet için bırak" : "Yeni sohbet için yukarı çek"}
      </span>
    </motion.div>
  )
})
