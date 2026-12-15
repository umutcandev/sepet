import * as React from "react"
import Image from "next/image"
import { RiPlugLine, RiSettings3Line } from "@remixicon/react"

import {
  brandBySlug,
  brandForName,
  brandTile,
  type ClientBrand,
} from "@/lib/mcp/client-brands"
import { cn } from "@/lib/utils"

const FALLBACK = { plug: RiPlugLine, settings: RiSettings3Line }

function resolve(
  name?: string | null,
  slug?: string | null
): ClientBrand | null {
  return slug !== undefined ? brandBySlug(slug) : brandForName(name)
}

/**
 * Tek renkli istemci logosu: SVG maske olarak çizilir, rengi metinden gelir
 * (kenar çubuğu, rozet, tablo). Tanınmayan istemcide yedek simge.
 */
export function ClientLogo({
  name,
  slug,
  fallback = "settings",
  className,
}: {
  name?: string | null
  slug?: string | null
  fallback?: keyof typeof FALLBACK
  className?: string
}) {
  const brand = resolve(name, slug)
  if (!brand) {
    const Icon = FALLBACK[fallback]
    return <Icon aria-hidden className={cn("size-4 shrink-0", className)} />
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
  const frame =
    "flex size-14 shrink-0 items-center justify-center rounded-[18.25%] smooth-shadow-ring-xs"
  if (!brand) {
    return (
      <span className={cn(frame, "bg-muted/60", className)}>
        <RiSettings3Line aria-hidden className="size-6 text-muted-foreground" />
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
          className="size-7.5 object-contain"
        />
      ) : (
        <span
          aria-hidden
          className="inline-block size-7"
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
