"use client"

import * as React from "react"
import Image, { type ImageProps } from "next/image"

import { cn } from "@/lib/utils"

const RETRY_DELAYS_MS = [1000, 1500, 2000, 3000, 5000, 8000]

type ProductImageProps = Omit<
  ImageProps,
  "src" | "alt" | "onLoad" | "onError" | "unoptimized"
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
  const [attempt, setAttempt] = React.useState(0)
  const [state, setState] = React.useState<"loading" | "loaded" | "failed">(
    "loading"
  )
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined)
  React.useEffect(() => () => clearTimeout(timer.current), [])

  if (!url || state === "failed") return <>{fallback}</>

  const src =
    attempt === 0 ? url : `${url}${url.includes("?") ? "&" : "?"}r=${attempt}`
  return (
    <>
      {state === "loading" && (
        <span
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-foreground/10"
        />
      )}
      <Image
        {...imageProps}
        src={src}
        alt=""
        unoptimized
        className={cn(className, state === "loading" && "opacity-0")}
        onLoad={() => setState("loaded")}
        onError={() => {
          const delay = RETRY_DELAYS_MS[attempt]
          if (delay === undefined) return setState("failed")
          timer.current = setTimeout(() => setAttempt(attempt + 1), delay)
        }}
      />
    </>
  )
}
