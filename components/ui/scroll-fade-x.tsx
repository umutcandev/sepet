"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * Yatay kaydırma kabı. Kenar solması maske değil zeminden saydama giden şerit
 * (bkz. assistant-conversations-group): rengi `--fade-bg`den, yalnız o yönde
 * içerik varken görünür.
 */
export function ScrollFadeX({
  className,
  viewportClassName,
  viewportTabIndex,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  viewportClassName?: string
  /** -1: kaydırma kabı Tab sırasına girmesin (Chrome kaydırılabilir kabı odaklanabilir yapar). */
  viewportTabIndex?: number
}) {
  const ref = React.useRef<HTMLDivElement>(null)
  const [fade, setFade] = React.useState({ start: false, end: false })

  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => {
      const max = el.scrollWidth - el.clientWidth
      const x = Math.abs(el.scrollLeft)
      const start = max > 1 && x > 1
      const end = max > 1 && x < max - 1
      setFade((p) => (p.start === start && p.end === end ? p : { start, end }))
    }
    measure()
    el.addEventListener("scroll", measure, { passive: true })
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => {
      el.removeEventListener("scroll", measure)
      ro.disconnect()
    }
  }, [])

  return (
    <div className={cn("relative min-w-0", className)} {...props}>
      <div
        ref={ref}
        tabIndex={viewportTabIndex}
        className={cn(
          "no-scrollbar overflow-x-auto overscroll-x-contain",
          viewportClassName
        )}
      >
        {children}
      </div>
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 start-0 w-6 bg-gradient-to-r from-(--fade-bg) to-transparent transition-opacity duration-200 rtl:bg-gradient-to-l",
          fade.start ? "opacity-100" : "opacity-0"
        )}
      />
      <div
        aria-hidden
        className={cn(
          "pointer-events-none absolute inset-y-0 end-0 w-6 bg-gradient-to-l from-(--fade-bg) to-transparent transition-opacity duration-200 rtl:bg-gradient-to-r",
          fade.end ? "opacity-100" : "opacity-0"
        )}
      />
    </div>
  )
}
