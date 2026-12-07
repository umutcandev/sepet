"use client"

import * as React from "react"
import {
  RiArrowDownSLine,
  RiArrowLeftSLine,
  RiArrowRightSLine,
  RiImageLine,
} from "@remixicon/react"

import { MarketLogo } from "@/components/market-logo"
import { ProductImage } from "@/components/product-image"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { ScrollFadeX } from "@/components/ui/scroll-fade-x"
import { Skeleton } from "@/components/ui/skeleton"
import { formatTL, formatTLOrDash, priceTier } from "@/lib/format"
import type { ProductDetail } from "@/lib/products/types"
import { cn } from "@/lib/utils"

export type ResultsState =
  | { kind: "loading" }
  | { kind: "gate"; gate: "auth" | "location"; onResolve: () => void }
  | { kind: "error"; rateLimited: boolean; onRetry: () => void }
  | { kind: "ok"; items: ProductDetail[] }

const SORTS = [
  { value: "relevance", label: "Önerilen" },
  { value: "price-asc", label: "En düşük fiyat" },
  { value: "price-desc", label: "En yüksek fiyat" },
  { value: "markets", label: "En çok market" },
] as const
type Sort = (typeof SORTS)[number]["value"]

const PAGE_SIZES = [10, 20, 50] as const
const ALL = "__all"

// Başlık ve satırlar aynı kolonları paylaşır: Ürün | Fiyatlar | Fiyat.
const COLS = "@2xl/search:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem]"

export function SearchResults({
  query,
  state,
  field,
  onSelect,
}: {
  query: string
  state: ResultsState
  field: React.ReactNode
  onSelect: (productId: string) => void
}) {
  // Yeni sorguda filtreler sıfırlanır; sayfa boyu tercih olarak kalır.
  const [view, setView] = React.useState({
    query,
    category: ALL as string,
    sort: "relevance" as Sort,
    page: 0,
  })
  if (view.query !== query) {
    setView({ query, category: ALL, sort: "relevance", page: 0 })
  }
  const { sort, page } = view
  const setPage = (p: number) => setView((v) => ({ ...v, page: p }))
  const [pageSize, setPageSize] = React.useState<number>(PAGE_SIZES[0])
  const cardRef = React.useRef<HTMLDivElement>(null)

  const items = state.kind === "ok" ? state.items : null

  const categories = React.useMemo(() => {
    const counts = new Map<string, number>()
    for (const it of items ?? []) {
      if (it.category) counts.set(it.category, (counts.get(it.category) ?? 0) + 1)
    }
    return [...counts].sort((a, b) => b[1] - a[1])
  }, [items])
  // Konum değişip havuz yenilenince seçili kategori yeni havuzda olmayabilir.
  const category = categories.some(([c]) => c === view.category)
    ? view.category
    : ALL

  const shown = React.useMemo(() => {
    const list = (items ?? []).filter(
      (it) => category === ALL || it.category === category
    )
    return sortItems(list, sort)
  }, [items, category, sort])

  const pageCount = Math.max(1, Math.ceil(shown.length / pageSize))
  const current = Math.min(page, pageCount - 1)
  const rows = shown.slice(current * pageSize, (current + 1) * pageSize)

  const goTo = (next: number) => {
    setPage(Math.min(pageCount - 1, Math.max(0, next)))
    // Kartın tepesi header'ın (64px; mobilde sticky, masaüstünde <main> onun altında) altında kaldıysa.
    const top = cardRef.current?.getBoundingClientRect().top
    if (top !== undefined && top < 64) {
      cardRef.current?.scrollIntoView({ block: "start" })
    }
  }

  const filtersDisabled = state.kind !== "ok" || state.items.length === 0

  return (
    <div className="flex flex-col gap-5">
      {/* Hep yerinde: canlı bölge ancak içeriği değişince okunur. */}
      <p aria-live="polite" className="sr-only">
        {state.kind === "ok" ? `${shown.length} ürün bulundu` : ""}
      </p>
      {/* Arama solda, filtreler sağda: iki kenar da alttaki kartla hizalı. */}
      <div className="flex flex-col gap-2 @2xl/search:flex-row @2xl/search:items-center @2xl/search:justify-between @2xl/search:gap-4">
        {field}
        <div className="grid grid-cols-2 gap-2 @2xl/search:flex @2xl/search:shrink-0">
          <FilterMenu
            label="Kategori"
            value={category}
            valueLabel={category === ALL ? "Tümü" : category}
            disabled={filtersDisabled}
            onChange={(v) => setView((s) => ({ ...s, category: v, page: 0 }))}
            options={[
              { value: ALL, label: "Tümü", count: items?.length ?? 0 },
              ...categories.map(([c, n]) => ({ value: c, label: c, count: n })),
            ]}
          />
          <FilterMenu
            label="Sırala"
            value={sort}
            valueLabel={SORTS.find((s) => s.value === sort)!.label}
            disabled={filtersDisabled}
            onChange={(v) => setView((s) => ({ ...s, sort: v as Sort, page: 0 }))}
            options={SORTS.map((s) => ({ value: s.value, label: s.label }))}
          />
        </div>
      </div>

      {state.kind === "loading" ? (
        <ResultsSkeleton />
      ) : state.kind === "gate" ? (
        <StateCard>
          <p className="text-sm text-muted-foreground">
            {state.gate === "auth"
              ? "Fiyatları görmek için giriş yap."
              : "Fiyatlar konumuna göre gelir. Önce konumunu seç."}
          </p>
          <Button variant="outline" size="lg" onClick={state.onResolve}>
            {state.gate === "auth" ? "Giriş yap" : "Konum seç"}
          </Button>
        </StateCard>
      ) : state.kind === "error" ? (
        <StateCard>
          <p role="alert" className="text-sm text-muted-foreground">
            {state.rateLimited
              ? "Kısa sürede çok fazla arama yaptın. Biraz bekleyip tekrar dene."
              : "Fiyat servisine şu an ulaşılamıyor."}
          </p>
          <Button variant="outline" size="lg" onClick={state.onRetry}>
            Tekrar dene
          </Button>
        </StateCard>
      ) : state.items.length === 0 ? (
        <StateCard>
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-foreground">“{query}”</span> için
            eşleşen ürün bulunamadı.
          </p>
        </StateCard>
      ) : (
        <Card ref={cardRef} className="scroll-mt-20 md:scroll-mt-4">
          <ColumnHeader />
          <CardContent>
            <ul className="divide-y">
              {rows.map((p) => (
                <ProductRow
                  key={p.productId}
                  product={p}
                  onSelect={() => onSelect(p.productId)}
                />
              ))}
            </ul>
          </CardContent>
          <Pagination
            page={current}
            pageCount={pageCount}
            pageSize={pageSize}
            count={shown.length}
            onPage={goTo}
            onPageSize={(size) => {
              setPageSize(size)
              setPage(0)
            }}
          />
        </Card>
      )}
    </div>
  )
}

function sortItems(list: ProductDetail[], sort: Sort): ProductDetail[] {
  if (sort === "relevance") return list
  const price = (p: ProductDetail, missing: number) => p.minPrice ?? missing
  return [...list].sort((a, b) =>
    sort === "price-asc"
      ? price(a, Infinity) - price(b, Infinity)
      : sort === "price-desc"
        ? price(b, -Infinity) - price(a, -Infinity)
        : b.marketCount - a.marketCount
  )
}

function FilterMenu({
  label,
  value,
  valueLabel,
  options,
  disabled,
  onChange,
}: {
  label: string
  value: string
  valueLabel: string
  options: { value: string; label: string; count?: number }[]
  disabled: boolean
  onChange: (value: string) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="lg"
          disabled={disabled}
          className="min-w-0 justify-between font-normal"
        >
          <span className="truncate">
            <span className="text-muted-foreground">{label}:</span> {valueLabel}
          </span>
          <RiArrowDownSLine className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-48">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.value} value={o.value}>
              <span className="min-w-0 truncate">{o.label}</span>
              {o.count !== undefined ? (
                <span className="ms-auto ps-4 text-xs text-muted-foreground tabular-nums">
                  {o.count}
                </span>
              ) : null}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function ColumnHeader() {
  return (
    <CardHeader
      className={cn(
        "hidden gap-x-4 px-4 text-xs text-muted-foreground @2xl/search:grid",
        COLS
      )}
    >
      <span>Ürün</span>
      <span>Market Fiyatları</span>
      <span>En Ucuz Fiyat</span>
    </CardHeader>
  )
}

function ProductRow({
  product,
  onSelect,
}: {
  product: ProductDetail
  onSelect: () => void
}) {
  const subtitle = [product.brand, product.category].filter(Boolean).join(" · ")
  const min = product.markets[0]?.price ?? 0
  const max = product.markets[product.markets.length - 1]?.price ?? 0

  return (
    <li
      className={cn(
        "relative grid grid-cols-1 items-center gap-x-4 gap-y-2.5 bg-(--fade-bg) px-4 py-3 transition-colors",
        "[--fade-bg:var(--color-card)] hover:[--fade-bg:color-mix(in_oklab,var(--color-muted)_35%,var(--color-card))]",
        "has-[button:focus-visible]:outline-2 has-[button:focus-visible]:-outline-offset-2 has-[button:focus-visible]:outline-ring",
        COLS
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="relative size-10 shrink-0 overflow-hidden rounded-md bg-muted outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10">
          <ProductImage
            url={product.imageUrl}
            fill
            sizes="40px"
            className="object-cover"
            fallback={
              <div className="flex size-full items-center justify-center text-muted-foreground">
                <RiImageLine className="size-4" />
              </div>
            }
          />
        </div>
        <div className="min-w-0">
          <button
            type="button"
            onClick={onSelect}
            className="block w-full truncate text-left text-sm font-medium outline-none after:absolute after:inset-0"
          >
            {product.name}
          </button>
          {subtitle ? (
            <p className="truncate text-xs text-muted-foreground">{subtitle}</p>
          ) : null}
        </div>
      </div>

      {/* Mobilde yok: en ucuz fiyat şeridin ilk rozetinde zaten okunuyor. */}
      <p className="hidden text-sm font-medium tabular-nums @2xl/search:col-start-3 @2xl/search:row-start-1 @2xl/search:block">
        {formatTLOrDash(product.minPrice)}
      </p>

      {product.markets.length > 0 ? (
        <ScrollFadeX
          onClick={onSelect}
          className="z-10 -mx-4 @2xl/search:col-start-2 @2xl/search:row-start-1 @2xl/search:mx-0"
          viewportClassName="px-4 @2xl/search:px-0"
          viewportTabIndex={-1}
        >
          <ul className="flex w-max gap-1.5">
            {product.markets.map((m) => (
              <li key={m.market}>
                <Badge
                  variant={priceTier(m.price, min, max)}
                  className="h-6 gap-1.5 rounded-full ps-0.5 pe-2.5 tabular-nums"
                >
                  {/* Logonun alt'ı yerine tek ad: yedek baş harfte de doğru okunur. */}
                  <span aria-hidden className="flex">
                    <MarketLogo name={m.market} size="xs" />
                  </span>
                  <span className="sr-only">{m.market}</span>
                  {formatTL(m.price)}
                </Badge>
              </li>
            ))}
          </ul>
        </ScrollFadeX>
      ) : (
        <p className="text-xs text-muted-foreground @2xl/search:col-start-2 @2xl/search:row-start-1">
          Fiyat bilgisi yok
        </p>
      )}
    </li>
  )
}

function Pagination({
  page,
  pageCount,
  pageSize,
  count,
  onPage,
  onPageSize,
}: {
  page: number
  pageCount: number
  pageSize: number
  count: number
  onPage: (page: number) => void
  onPageSize: (size: number) => void
}) {
  const from = page * pageSize + 1
  const to = Math.min(count, (page + 1) * pageSize)

  return (
    <CardFooter className="grid grid-cols-[1fr_auto_1fr] gap-2 pr-1.5 pl-4">
      <p className="text-xs text-muted-foreground tabular-nums">
        {from}–{to} / {count}
      </p>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Önceki sayfa"
          disabled={page === 0}
          onClick={() => onPage(page - 1)}
        >
          <RiArrowLeftSLine />
        </Button>
        <PageInput
          key={page}
          page={page}
          pageCount={pageCount}
          onCommit={onPage}
        />
        <span className="px-1 text-xs text-muted-foreground tabular-nums">
          / {pageCount}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Sonraki sayfa"
          disabled={page >= pageCount - 1}
          onClick={() => onPage(page + 1)}
        >
          <RiArrowRightSLine />
        </Button>
      </div>
      <div className="flex items-center justify-end gap-2">
        <span className="hidden text-xs text-muted-foreground @md/search:inline">
          Görüntüle
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              aria-label={`Sayfa başına ${pageSize} ürün`}
              className="tabular-nums"
            >
              {pageSize}
              <RiArrowDownSLine className="text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-auto min-w-20">
            <DropdownMenuRadioGroup
              value={String(pageSize)}
              onValueChange={(v) => onPageSize(Number(v))}
            >
              {PAGE_SIZES.map((s) => (
                <DropdownMenuRadioItem key={s} value={String(s)}>
                  <span className="tabular-nums">{s}</span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </CardFooter>
  )
}

function PageInput({
  page,
  pageCount,
  onCommit,
}: {
  page: number
  pageCount: number
  onCommit: (page: number) => void
}) {
  const [draft, setDraft] = React.useState(String(page + 1))
  // Yalnız gerçekten başka sayfaya gidiliyorsa: aynı sayfa (blur, "0", fazlası) kutuyu düzeltir.
  const commit = () => {
    const n = Number.parseInt(draft, 10)
    const target = Number.isFinite(n) ? Math.min(pageCount, Math.max(1, n)) - 1 : page
    if (target !== page) onCommit(target)
    else setDraft(String(page + 1))
  }

  return (
    <Input
      aria-label="Sayfa"
      inputMode="numeric"
      value={draft}
      onChange={(e) => setDraft(e.target.value.replace(/\D/g, "").slice(0, 3))}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit()
      }}
      disabled={pageCount <= 1}
      className="h-7 w-9 px-1 text-center tabular-nums md:text-xs"
    />
  )
}

function ResultsSkeleton() {
  return (
    <Card aria-busy="true">
      <ColumnHeader />
      <CardContent>
        <ul className="divide-y">
          {Array.from({ length: 6 }).map((_, i) => (
            <li
              key={i}
              className={cn(
                "grid grid-cols-1 items-center gap-x-4 gap-y-2.5 px-4 py-3",
                COLS
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                <Skeleton className="size-10 shrink-0 rounded-md" />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <Skeleton className="h-3.5 w-3/4" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
              </div>
              <Skeleton className="hidden h-4 w-16 @2xl/search:col-start-3 @2xl/search:row-start-1 @2xl/search:block" />
              <div className="flex gap-1.5 overflow-hidden @2xl/search:col-start-2 @2xl/search:row-start-1">
                {Array.from({ length: 4 }).map((_, j) => (
                  <Skeleton key={j} className="h-6 w-20 rounded-full" />
                ))}
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  )
}

function StateCard({ children }: { children: React.ReactNode }) {
  return (
    <Card>
      <CardContent className="flex min-h-60 flex-col items-center justify-center gap-3 px-6 py-12 text-center">
        {children}
      </CardContent>
    </Card>
  )
}
