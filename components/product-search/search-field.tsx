"use client"

import * as React from "react"
import {
  RiArrowRightLine,
  RiBarcodeBoxLine,
  RiImageLine,
  RiSearchLine,
} from "@remixicon/react"

import { MarketLogo } from "@/components/market-logo"
import { ProductImage } from "@/components/product-image"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { Skeleton } from "@/components/ui/skeleton"
import { formatTLOrDash } from "@/lib/format"
import type { ProductDetail } from "@/lib/products/types"
import { useUserLocation } from "@/lib/stores/location"
import { useRecentSearches } from "@/lib/stores/recent-searches"
import { cn } from "@/lib/utils"

const PRODUCT_COUNT = 4
const RECENT_COUNT = 2
// İskelet hemen açıldığı için bekleme hissedilmiyor; daha kısası dakikalık
// istek limitini (sonuç sayfasıyla ortak) her tuşta harcıyordu.
const DEBOUNCE_MS = 300

type Suggestions = { items: ProductDetail[]; total: number | null; more: boolean }
type Option =
  | { kind: "product"; product: ProductDetail }
  | { kind: "query"; query: string }
  | { kind: "all"; query: string; total: number | null; more: boolean }

const countFmt = new Intl.NumberFormat("tr-TR")

type Props = {
  value: string
  onValueChange: (value: string) => void
  onSubmit: (query: string) => void
  onPickProduct: (product: ProductDetail) => void
  onScan: () => void
  /** Öneriler oturum ve konum ister; yoksa alan düz arama kutusu gibi çalışır. */
  suggestionsEnabled: boolean
  variant: "hero" | "toolbar"
  inputRef?: React.Ref<HTMLInputElement>
  autoFocus?: boolean
  className?: string
}

export function SearchField({
  value,
  onValueChange,
  onSubmit,
  onPickProduct,
  onScan,
  suggestionsEnabled,
  variant,
  inputRef,
  autoFocus,
  className,
}: Props) {
  const listId = React.useId()
  const [focused, setFocused] = React.useState(false)
  // Yalnız kullanıcı yazınca açılır; sonuç sayfasındaki dolu alana odaklanmak
  // aynı sorguyu tekrar önermesin.
  const [typed, setTyped] = React.useState(false)
  const [active, setActive] = React.useState(-1)
  const recent = useRecentSearches()
  const { data: suggestions, loading } = useSuggestions(
    value,
    suggestionsEnabled && typed && focused
  )

  const query = value.trim().replace(/\s+/g, " ")
  const lower = query.toLocaleLowerCase("tr")
  // Ürünler beklenirken de liste açık: ürünlerin yerinde iskelet, "tüm sonuçlar" kullanılabilir.
  const products: Option[] = (suggestions?.items ?? []).map((product) => ({
    kind: "product",
    product,
  }))
  const queries: Option[] = recent
    .filter((r) => {
      const l = r.toLocaleLowerCase("tr")
      return l !== lower && l.startsWith(lower)
    })
    .slice(0, RECENT_COUNT)
    .map((r) => ({ kind: "query", query: r }))
  const options: Option[] =
    suggestions || loading
      ? [
          ...products,
          ...queries,
          {
            kind: "all",
            query,
            total: suggestions?.total ?? null,
            more: suggestions?.more ?? false,
          },
        ]
      : []

  const open = focused && typed && options.length > 0
  const activeIndex = open ? Math.min(active, options.length - 1) : -1

  const close = () => {
    setTyped(false)
    setActive(-1)
  }

  const choose = (option: Option) => {
    close()
    if (option.kind === "product") onPickProduct(option.product)
    else onSubmit(option.query)
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open) return
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      const step = e.key === "ArrowDown" ? 1 : -1
      setActive((i) => {
        const next = Math.min(i, options.length - 1) + step
        return next < -1 ? options.length - 1 : next >= options.length ? -1 : next
      })
    } else if (e.key === "Enter" && activeIndex >= 0) {
      e.preventDefault()
      choose(options[activeIndex])
    } else if (e.key === "Escape") {
      e.preventDefault()
      close()
    }
  }

  const hero = variant === "hero"
  const scanButton = (
    <Button
      type="button"
      variant={hero ? "ghost" : "outline"}
      size="icon-lg"
      aria-label="Barkod tara"
      onClick={(e) => {
        e.currentTarget.blur()
        onScan()
      }}
    >
      <RiBarcodeBoxLine className={cn(hero && "size-5")} />
    </Button>
  )

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault()
        close()
        onSubmit(value)
      }}
      className={cn("relative flex items-center gap-2", className)}
    >
      <InputGroup
        className={cn(
          hero
            ? "h-14 rounded-2xl border-composer-edge bg-composer pr-2.5 dark:bg-composer"
            : "surface-well-fill h-9"
        )}
      >
        <InputGroupAddon className={cn(hero && "pl-4")}>
          <RiSearchLine className={cn(hero && "size-5")} aria-hidden />
        </InputGroupAddon>
        <InputGroupInput
          ref={inputRef}
          type="search"
          inputMode="search"
          enterKeyHint="search"
          role="combobox"
          aria-label="Ürün adı ya da barkod"
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={
            activeIndex >= 0 ? `${listId}-${activeIndex}` : undefined
          }
          value={value}
          onChange={(e) => {
            onValueChange(e.target.value)
            // autoFocus'ta focus olayı kaçabiliyor; yazan alan zaten odakta.
            setFocused(true)
            setTyped(true)
            setActive(-1)
          }}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder="Barkod, ürün adı ya da marka"
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          maxLength={100}
          className={cn(
            "[&::-webkit-search-cancel-button]:hidden",
            hero && "text-base md:text-base"
          )}
        />
        {value.length === 0 ? (
          <InputGroupAddon align="inline-end" className="pointer-coarse:hidden">
            <Kbd>/</Kbd>
          </InputGroupAddon>
        ) : null}
        {hero ? (
          <InputGroupAddon
            align="inline-end"
            className="gap-1 pr-0 has-[>button]:mr-0"
          >
            {scanButton}
            {/* `disabled` YOK: InputGroup'un `has-disabled:opacity-50`i bütün
                alanı soluk gösterirdi. Kısa sorguyu `search` zaten yok sayıyor. */}
            <Button type="submit" variant="default" size="icon-lg" aria-label="Ara">
              <RiArrowRightLine />
            </Button>
          </InputGroupAddon>
        ) : null}
      </InputGroup>

      {hero ? null : (
        <>
          {scanButton}
          <Button
            type="submit"
            variant="default"
            size="lg"
            disabled={value.trim().length < 2}
          >
            Ara
          </Button>
        </>
      )}

      {open ? (
        <div className="absolute inset-x-0 top-full z-30 mt-2 rounded-xl bg-popover p-1 text-popover-foreground smooth-shadow-ring-md">
          <ul id={listId} role="listbox" aria-label="Öneriler" aria-busy={loading}>
            {loading ? (
              <>
                <GroupLabel>Ürünler</GroupLabel>
                {Array.from({ length: PRODUCT_COUNT }).map((_, i) => (
                  <li
                    key={`skeleton-${i}`}
                    role="presentation"
                    className="flex items-center gap-3 px-2 py-1.5"
                  >
                    <Skeleton className="size-8 shrink-0 rounded-md" />
                    <Skeleton className="h-3.5 w-full max-w-56" />
                    <Skeleton className="ms-auto h-3.5 w-16 shrink-0" />
                  </li>
                ))}
              </>
            ) : null}
            {options.map((option, i) => (
              <React.Fragment key={i}>
                {i === 0 && products.length > 0 ? (
                  <GroupLabel>Ürünler</GroupLabel>
                ) : null}
                {i === products.length && queries.length > 0 ? (
                  <>
                    {products.length > 0 ? <Separator /> : null}
                    <GroupLabel>Son aramaların</GroupLabel>
                  </>
                ) : null}
                {option.kind === "all" && (products.length > 0 || queries.length > 0) ? (
                  <Separator />
                ) : null}
                <li
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === activeIndex}
                  data-active={i === activeIndex || undefined}
                  // Odak alanda kalsın: blur listeyi tıklamadan önce kapatırdı.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseMove={() => setActive(i)}
                  onClick={() => choose(option)}
                  className="flex cursor-default items-center gap-3 rounded-lg px-2 py-1.5 text-sm data-active:bg-accent"
                >
                  {option.kind === "product" ? (
                    <ProductOption product={option.product} query={query} />
                  ) : option.kind === "query" ? (
                    <QueryOption query={option.query} typed={query} />
                  ) : (
                    <AllResultsOption
                      query={option.query}
                      total={option.total}
                      more={option.more}
                    />
                  )}
                </li>
              </React.Fragment>
            ))}
          </ul>
          <div aria-hidden className={cn(SEPARATOR, "pointer-coarse:hidden")} />
          <div className="flex flex-wrap gap-x-4 gap-y-1 px-2 py-1.5 text-xs text-muted-foreground pointer-coarse:hidden">
            <span className="inline-flex items-center gap-1.5">
              <Kbd>Enter</Kbd> tüm sonuçlar
            </span>
            <span className="inline-flex items-center gap-1.5">
              <KbdGroup>
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd>
              </KbdGroup>
              gezin
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Kbd>Esc</Kbd> kapat
            </span>
          </div>
        </div>
      ) : null}
    </form>
  )
}

// `border-t`, 1px'lik zemin DEĞİL: kesirli bir y'de zemin iki piksele yayılıp
// kalın görünüyordu; kenarlık tam piksele oturur. İki ayraç da bunu kullanır.
const SEPARATOR = "mx-2 my-1 border-t border-border"

function Separator() {
  return <li role="presentation" className={SEPARATOR} />
}

function GroupLabel({ children }: { children: React.ReactNode }) {
  return (
    <li role="presentation" className="px-2 pt-1.5 pb-1 text-xs text-muted-foreground">
      {children}
    </li>
  )
}

function ProductOption({
  product,
  query,
}: {
  product: ProductDetail
  query: string
}) {
  const cheapest = product.markets[0]
  return (
    <>
      <div className="relative size-8 shrink-0 overflow-hidden rounded-md bg-muted outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10">
        <ProductImage
          url={product.imageUrl}
          fill
          sizes="32px"
          className="object-cover"
          fallback={
            <div className="flex size-full items-center justify-center text-muted-foreground">
              <RiImageLine className="size-4" />
            </div>
          }
        />
      </div>
      <span className="min-w-0 flex-1 truncate">
        <Highlight text={product.name} query={query} />
      </span>
      {cheapest ? (
        // Sonuç listesindeki market rozetleriyle aynı biçim; mobilde yalnız logo.
        <Badge
          variant="secondary"
          className="h-6 gap-1.5 rounded-full ps-0.5 pe-0.5 font-normal sm:pe-2.5"
        >
          <MarketLogo name={cheapest.market} size="xs" />
          <span className="hidden sm:inline">{cheapest.market}</span>
        </Badge>
      ) : null}
      <span className="w-16 shrink-0 text-right font-medium tabular-nums">
        {formatTLOrDash(product.minPrice)}
      </span>
    </>
  )
}

function QueryOption({ query, typed }: { query: string; typed: string }) {
  return (
    <>
      <span className="flex size-8 shrink-0 items-center justify-center text-muted-foreground">
        <RiSearchLine className="size-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1 truncate">
        <Highlight text={query} query={typed} />
      </span>
    </>
  )
}

/** Listenin sonu: önerilerin devamı olduğunu söyler, sonuç sayfasına götürür. */
function AllResultsOption({
  query,
  total,
  more,
}: {
  query: string
  total: number | null
  more: boolean
}) {
  return (
    <>
      <span className="min-w-0 flex-1 truncate font-medium">
        “{query}” için tüm sonuçları gör
      </span>
      {total !== null ? (
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          {countFmt.format(total)}
          {more ? "+" : ""} sonuç
        </span>
      ) : null}
      <RiArrowRightLine className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </>
  )
}

// Aynı sorgu (silip yeniden yazınca) tekrar istek atmasın. Konum anahtarın parçası.
const suggestionCache = new Map<string, Suggestions>()
const SUGGESTION_CACHE_MAX = 50

function useSuggestions(
  query: string,
  enabled: boolean
): { data: Suggestions | null; loading: boolean } {
  const { location } = useUserLocation()
  const q = query.trim().replace(/\s+/g, " ").toLocaleLowerCase("tr")
  const scope = location ? `${location.lat},${location.lng},${location.distance}` : ""
  const key = enabled && q.length >= 2 ? `${scope}\n${q}` : null
  // Sonuç önbellekte; state yalnız yeniden çizim ve başarısız anahtar için.
  const [settled, setSettled] = React.useState<{ key: string; failed: boolean } | null>(
    null
  )

  React.useEffect(() => {
    if (!key || suggestionCache.has(key)) return
    const ctrl = new AbortController()
    const t = setTimeout(() => {
      fetch(
        `/api/products/search?size=${PRODUCT_COUNT}&q=${encodeURIComponent(q)}`,
        { signal: ctrl.signal }
      )
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`)
          return res.json() as Promise<Suggestions>
        })
        .then((data) => {
          if (suggestionCache.size >= SUGGESTION_CACHE_MAX) {
            suggestionCache.delete(suggestionCache.keys().next().value!)
          }
          suggestionCache.set(key, data)
          setSettled({ key, failed: false })
        })
        .catch(() => {
          // Hata önbelleğe yazılmaz: aynı sorgu tekrar yazılınca yeniden denenir.
          if (!ctrl.signal.aborted) setSettled({ key, failed: true })
        })
    }, DEBOUNCE_MS)
    return () => {
      clearTimeout(t)
      ctrl.abort()
    }
  }, [key, q])

  if (!key) return { data: null, loading: false }
  const data = suggestionCache.get(key) ?? null
  const failed = settled?.key === key && settled.failed
  return { data, loading: !data && !failed }
}

function Highlight({ text, query }: { text: string; query: string }) {
  const lower = text.toLocaleLowerCase("tr")
  const marks = new Array<boolean>(text.length).fill(false)
  for (const token of query.toLocaleLowerCase("tr").split(/\s+/)) {
    if (!token) continue
    const at = lower.indexOf(token)
    if (at >= 0) marks.fill(true, at, at + token.length)
  }

  const parts: { text: string; mark: boolean }[] = []
  for (let i = 0; i < text.length; i++) {
    const last = parts[parts.length - 1]
    if (last && last.mark === marks[i]) last.text += text[i]
    else parts.push({ text: text[i], mark: marks[i] })
  }

  return (
    <>
      {parts.map((p, i) =>
        p.mark ? (
          <span key={i} className="font-medium text-foreground">
            {p.text}
          </span>
        ) : (
          <span key={i} className="text-muted-foreground">
            {p.text}
          </span>
        )
      )}
    </>
  )
}
