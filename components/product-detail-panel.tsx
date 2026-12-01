"use client"

import * as React from "react"
import Image from "next/image"
import { RiImageLine } from "@remixicon/react"

import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableRow,
} from "@/components/ui/table"
import {
  ResponsiveDialogBody,
  ResponsiveDialogDescription,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/ui/responsive-dialog"
import {
  formatRelative,
  formatTL,
  priceTier,
} from "@/lib/format"
import { MarketLogo } from "@/components/market-logo"
import { DepotInfo } from "@/components/assistant/depot-info"
import type { ProductDetail } from "@/lib/products/types"

type Props = {
  productId: string
}

export function ProductDetailPanel({ productId }: Props) {
  const [detail, setDetail] = React.useState<ProductDetail | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    let active = true
    // Data fetch on productId change: reset loading/error before issuing request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true)
    setError(null)
    fetch(`/api/products/${encodeURIComponent(productId)}`)
      .then(async (res) => {
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: string
          } | null
          throw new Error(body?.error ?? `HTTP ${res.status}`)
        }
        return res.json() as Promise<{ detail: ProductDetail }>
      })
      .then((data) => {
        if (!active) return
        setDetail(data.detail)
      })
      .catch((err: Error) => {
        if (!active) return
        setError(err.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [productId])

  if (loading) return <DetailSkeleton />

  if (error || !detail) {
    return (
      <>
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Ürün yüklenemedi</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            {error ?? "Bilinmeyen hata"}
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
      </>
    )
  }

  const min = detail.minPrice ?? 0
  const max = detail.maxPrice ?? 0
  // "en ucuz" yalnızca gerçekten en düşük fiyatlı market(ler)e takılır. Tüm
  // marketler aynı fiyattaysa (min === max) "en ucuz" anlamsızdır → hiç gösterme.
  const hasCheapest = min < max
  const subtitle =
    [detail.brand, detail.category].filter(Boolean).join(" · ") || null

  return (
    <>
      <ResponsiveDialogHeader>
        <div className="flex items-start gap-3 pr-6 text-left">
          <DetailThumb key={detail.imageUrl ?? ""} url={detail.imageUrl} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="space-y-0.5">
              <ResponsiveDialogTitle className="line-clamp-2 text-[0.9375rem] font-medium leading-snug">
                {detail.name}
              </ResponsiveDialogTitle>
              {subtitle && (
                <ResponsiveDialogDescription className="truncate text-xs">
                  {subtitle}
                </ResponsiveDialogDescription>
              )}
            </div>
          </div>
        </div>
      </ResponsiveDialogHeader>

      <ResponsiveDialogBody>
        {detail.markets.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border/60 bg-muted/30 px-4 py-8 text-center text-xs text-muted-foreground">
            Bu ürün için henüz market fiyat verisi yok.
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg smooth-shadow-ring-xs">
            <div className="max-h-[55vh] overflow-y-auto md:max-h-[420px]">
              <Table className="table-fixed">
                <TableBody>
                  {detail.markets.map((m, idx) => {
                    const tier = priceTier(m.price, min, max)
                    return (
                      <TableRow
                        key={`${m.market}-${idx}`}
                        className="last:border-b-0 hover:bg-muted/30"
                      >
                        <TableCell className="overflow-hidden px-3 py-2.5 align-middle">
                          <div className="flex items-center gap-2">
                            <MarketLogo name={m.market} size="sm" />
                            <span
                              className="truncate text-sm font-medium text-foreground"
                              title={m.market}
                            >
                              {m.market}
                            </span>
                            <DepotInfo
                              depotName={m.depotName}
                              market={m.market}
                            />
                            {hasCheapest && m.price === min && (
                              <Badge
                                variant="success"
                                className="h-4 shrink-0 px-1.5 text-[0.625rem] font-medium tracking-tight"
                              >
                                en ucuz
                              </Badge>
                            )}
                          </div>
                          {m.priceModifiedAt && (
                            <div className="truncate text-[0.625rem] text-muted-foreground/70">
                              {formatRelative(m.priceModifiedAt)}{" "}
                              güncellendi
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="w-[120px] whitespace-nowrap px-3 py-2.5 text-right align-middle">
                          <div className="flex items-center justify-end gap-1">
                            <Badge
                              variant={tier}
                              className="h-5 px-2 text-[0.6875rem] font-medium tabular-nums"
                            >
                              {formatTL(m.price)}
                            </Badge>
                          </div>
                          {m.unitPrice && (
                            <div className="mt-0.5 truncate text-[0.625rem] text-muted-foreground/70">
                              {m.unitPrice}
                            </div>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        <p className="text-[0.625rem] text-muted-foreground/60">
          Veri {formatRelative(detail.cachedAt)} önbelleğe alındı.
        </p>
      </ResponsiveDialogBody>
    </>
  )
}

function DetailThumb({ url }: { url: string | null }) {
  // Görsel henüz üretilmemiş olabilir; yüklenemezse yer tutucu gösterilir.
  const [failed, setFailed] = React.useState(false)
  if (!url || failed) {
    return (
      <div className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
        <RiImageLine className="size-5" />
      </div>
    )
  }
  return (
    <div className="relative size-14 shrink-0 overflow-hidden rounded-lg bg-muted outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10">
      <Image
        src={url}
        alt=""
        fill
        sizes="56px"
        className="object-cover"
        unoptimized
        onError={() => setFailed(true)}
      />
    </div>
  )
}

function DetailSkeleton() {
  return (
    <>
      <ResponsiveDialogHeader>
        <ResponsiveDialogTitle className="sr-only">
          Ürün yükleniyor
        </ResponsiveDialogTitle>
        <div className="flex items-start gap-3 pr-6">
          <Skeleton className="size-14 shrink-0 rounded-lg" />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="space-y-1">
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          </div>
        </div>
      </ResponsiveDialogHeader>
      <ResponsiveDialogBody>
        <div className="overflow-hidden rounded-lg smooth-shadow-ring-xs">
          <div className="divide-y">
            {Array.from({ length: 5 }).map((_, i) => (
              <div
                key={i}
                className="flex items-center justify-between gap-2 px-3 py-2.5"
              >
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-5 w-20 rounded-md" />
              </div>
            ))}
          </div>
        </div>
      </ResponsiveDialogBody>
    </>
  )
}
