"use client"

import * as React from "react"
import { RiCloseLine, RiZoomInLine } from "@remixicon/react"

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { NoImageLabel } from "@/components/no-image-label"
import { ProductImage } from "@/components/product-image"
import { cn } from "@/lib/utils"

/** Küçük ürün görselini tıklanınca büyük hâliyle açar; görsel yoksa yalnız çocuğu çizer. */
export function ProductImageZoom({
  url,
  name,
  className,
  children,
}: {
  url: string | null
  name: string
  className?: string
  children: React.ReactNode
}) {
  if (!url) return <>{children}</>

  return (
    <Dialog>
      <DialogTrigger
        aria-label={`${name} görselini büyüt`}
        className={cn(
          "relative shrink-0 cursor-zoom-in rounded-md outline-none transition-opacity hover:opacity-85 focus-visible:ring-3 focus-visible:ring-ring/50",
          className
        )}
      >
        {children}
        <span
          aria-hidden
          className="pointer-events-none absolute top-0.5 right-0.5 grid size-3.5 place-items-center rounded-[calc(var(--radius-md)-2px)] bg-white/90 text-neutral-600 shadow-xs ring-1 ring-black/10"
        >
          <RiZoomInLine className="size-2.5" />
        </span>
      </DialogTrigger>
      {/* Görsel zemini her temada beyaz; çarpı renkleri bu yüzden sabit. */}
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="aspect-square gap-0 overflow-hidden bg-white p-0 sm:max-w-md"
      >
        <DialogTitle className="sr-only">{name}</DialogTitle>
        <ProductImage
          url={url}
          fill
          sizes="448px"
          className="object-contain p-6"
          fallback={
            <div className="flex size-full items-center justify-center">
              <NoImageLabel className="text-xs" />
            </div>
          }
        />
        <DialogClose
          aria-label="Kapat"
          className="absolute top-2.5 right-2.5 grid size-8 place-items-center rounded-full bg-black/6 text-neutral-600 transition-colors outline-none hover:bg-black/12 hover:text-neutral-900 focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <RiCloseLine className="size-4.5" />
        </DialogClose>
      </DialogContent>
    </Dialog>
  )
}
