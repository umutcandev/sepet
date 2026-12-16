import * as React from "react"
import Image from "next/image"
import { RiPlugLine } from "@remixicon/react"

import {
  brandBySlug,
  brandForName,
  brandTile,
  type ClientBrand,
} from "@/lib/mcp/client-brands"
import { cn } from "@/lib/utils"

function resolve(
  name?: string | null,
  slug?: string | null
): ClientBrand | null {
  return slug !== undefined ? brandBySlug(slug) : brandForName(name)
}

/**
 * İstemci logosu. Varsayılan tek renk (maske, rengi metinden); `colored` ile
 * markanın renkli logosu varsa o. Tanınmayan istemcide yedek simge.
 */
export function ClientLogo({
  name,
  slug,
  colored = false,
  className,
}: {
  name?: string | null
  slug?: string | null
  colored?: boolean
  className?: string
}) {
  const brand = resolve(name, slug)
  if (!brand) {
    return (
      <RiPlugLine aria-hidden className={cn("size-4 shrink-0", className)} />
    )
  }
  if (colored && brand.color) {
    return (
      <Image
        src={`/client-logos/${brand.slug}-color.svg`}
        alt=""
        width={16}
        height={16}
        unoptimized
        className={cn("size-4 shrink-0 object-contain", className)}
      />
    )
  }
  const url = `/client-logos/${brand.slug}${brand.mono ? "" : "-color"}.svg`
  return (
    <span
      aria-hidden
      className={cn("inline-block size-4 shrink-0 bg-current", className)}
      style={maskStyle(url)}
    />
  )
}

const maskStyle = (url: string): React.CSSProperties => ({
  maskImage: `url(${url})`,
  WebkitMaskImage: `url(${url})`,
  maskSize: "contain",
  WebkitMaskSize: "contain",
  maskRepeat: "no-repeat",
  WebkitMaskRepeat: "no-repeat",
  maskPosition: "center",
  WebkitMaskPosition: "center",
})

/**
 * Rıza kartı karosu: uygulama ikonu gibi markanın zemini ve simgesi
 * (bkz. brandTile). Temadan bağımsız; tanınmayan istemcide nötr karo.
 */
export function ClientBrandTile({
  slug,
  className,
}: {
  slug: string | null
  className?: string
}) {
  const brand = brandBySlug(slug)
  // İç ikon karoya oranla: className ile boyut değişse de oran korunur.
  const frame =
    "flex size-14 shrink-0 items-center justify-center rounded-[18.25%] smooth-shadow-ring-xs"
  if (!brand) {
    return (
      <span className={cn(frame, "bg-muted/60", className)}>
        <RiPlugLine aria-hidden className="size-[43%] text-muted-foreground" />
      </span>
    )
  }
  const tile = brandTile(brand)
  return (
    <span className={cn(frame, className)} style={{ backgroundColor: tile.bg }}>
      {tile.fg.kind === "color" ? (
        <Image
          src={`/client-logos/${brand.slug}-color.svg`}
          alt=""
          width={30}
          height={30}
          unoptimized
          className="size-[54%] object-contain"
        />
      ) : (
        <span
          aria-hidden
          className="inline-block size-1/2"
          style={{
            backgroundColor: tile.fg.color,
            ...maskStyle(
              `/client-logos/${brand.slug}${brand.mono ? "" : "-color"}.svg`
            ),
          }}
        />
      )}
    </span>
  )
}
