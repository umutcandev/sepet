"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"
import { RiMapPin2Line } from "@remixicon/react"

import { BarcodeScannerDialog } from "@/components/barcode-scanner-dialog"
import { ProductDetailPanel } from "@/components/product-detail-panel"
import { SearchField } from "@/components/product-search/search-field"
import { SearchIdle } from "@/components/product-search/search-idle"
import {
  SearchResults,
  type ResultsState,
} from "@/components/product-search/search-results"
import { useCurrentUser } from "@/components/providers/session-provider"
import { Button } from "@/components/ui/button"
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
} from "@/components/ui/responsive-dialog"
import { useRequireAuth } from "@/lib/hooks/use-require-auth"
import { useRequireLocation } from "@/lib/hooks/use-require-location"
import type { ProductDetail } from "@/lib/products/types"
import { useUserLocation } from "@/lib/stores/location"
import { locationDialog } from "@/lib/stores/location-dialog"
import { loginDialog } from "@/lib/stores/login-dialog"
import { recentSearches } from "@/lib/stores/recent-searches"

const MAX_QUERY_LENGTH = 100

const clampQuery = (raw: string | null) =>
  (raw ?? "").trim().replace(/\s+/g, " ").slice(0, MAX_QUERY_LENGTH)

type Fetched =
  | { key: string; items: ProductDetail[] }
  | { key: string; error: "rate_limited" | "failed" }

// Geri/ileri gezinmede aynı havuz yeniden istenmesin (dakikalık istek limiti
// öneri listesiyle ortak). Son 10 havuz, 5 dk.
const POOL_CACHE_MAX = 10
const POOL_TTL_MS = 5 * 60_000
const poolCache = new Map<string, ProductDetail[]>()

function cachePool(key: string, items: ProductDetail[]) {
  if (poolCache.size >= POOL_CACHE_MAX) {
    poolCache.delete(poolCache.keys().next().value!)
  }
  poolCache.set(key, items)
  setTimeout(() => {
    if (poolCache.get(key) === items) poolCache.delete(key)
  }, POOL_TTL_MS)
}

/** Gönderilen sorgu URL'de (`?q=`) durur: geri tuşu boş ekrana döner, arama paylaşılabilir. */
export function ProductSearchPage({ initialQuery = "" }: { initialQuery?: string }) {
  const submitted = clampQuery(useSearchParams().get("q"))
  const hasQuery = submitted.length >= 2

  const [draft, setDraft] = React.useState({
    for: submitted,
    value: clampQuery(initialQuery) || submitted,
  })
  if (draft.for !== submitted) setDraft({ for: submitted, value: submitted })

  const [selected, setSelected] = React.useState<{
    id: string
    initial?: ProductDetail
  } | null>(null)
  const [scannerOpen, setScannerOpen] = React.useState(false)
  const [retry, setRetry] = React.useState(0)
  const [fetched, setFetched] = React.useState<Fetched | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)

  const guard = useRequireAuth()
  const locationGuard = useRequireLocation()
  const { isAuthenticated, loading: sessionLoading } = useCurrentUser()
  const { location, hasLocation } = useUserLocation()

  const gate = !hasQuery
    ? "none"
    : sessionLoading
      ? "session"
      : !isAuthenticated
        ? "auth"
        : !hasLocation
          ? "location"
          : "ready"

  // Konum değişince fiyatlar değişir: anahtar ona da bağlı.
  const locationKey = location
    ? `${location.lat},${location.lng},${location.distance},${location.depotIds.join(".")}`
    : ""
  const poolKey = gate === "ready" ? `${submitted}\n${locationKey}` : null
  const fetchKey = poolKey && `${poolKey}\n${retry}`
  const cachedPool = poolKey ? poolCache.get(poolKey) : undefined

  React.useEffect(() => {
    if (!fetchKey || !poolKey || poolCache.has(poolKey)) return
    const ctrl = new AbortController()
    fetch(`/api/products/search?q=${encodeURIComponent(submitted)}`, {
      signal: ctrl.signal,
    })
      .then(async (res) => {
        if (res.status === 429) throw new Error("rate_limited")
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return (await res.json()) as { items: ProductDetail[] }
      })
      .then((data) => {
        cachePool(poolKey, data.items)
        setFetched({ key: fetchKey, items: data.items })
        if (data.items.length > 0) recentSearches.add(submitted)
      })
      .catch((err: Error) => {
        if (ctrl.signal.aborted) return
        setFetched({
          key: fetchKey,
          error: err.message === "rate_limited" ? "rate_limited" : "failed",
        })
      })
    return () => ctrl.abort()
  }, [fetchKey, poolKey, submitted])

  // Vitrinden aranınca odaklı alan kalkar; masaüstünde odak araç çubuğundaki
  // alana geçsin (mobilde klavye kapanmış kalır).
  const wasIdleRef = React.useRef(!hasQuery)
  React.useEffect(() => {
    const wasIdle = wasIdleRef.current
    wasIdleRef.current = !hasQuery
    if (!hasQuery || !wasIdle) return
    if (window.matchMedia("(pointer: coarse)").matches) return
    if (document.activeElement && document.activeElement !== document.body) return
    inputRef.current?.focus({ preventScroll: true })
  }, [hasQuery])

  // Kapıdaki sorgu için modal bir kez açılır; kaydedilince arama kendiliğinden koşar.
  const promptedRef = React.useRef<string | null>(null)
  React.useEffect(() => {
    if (gate !== "auth" && gate !== "location") return
    const key = `${gate}\n${submitted}`
    if (promptedRef.current === key) return
    promptedRef.current = key
    if (gate === "auth") loginDialog.open()
    else locationDialog.open()
  }, [gate, submitted])

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return
      const target = e.target as HTMLElement | null
      if (target?.closest("input, textarea, select, [contenteditable]")) return
      if (document.querySelector('[role="dialog"][data-state="open"]')) return
      e.preventDefault()
      inputRef.current?.focus()
      inputRef.current?.select()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const search = (raw: string) => {
    const q = clampQuery(raw)
    if (q.length < 2) return
    if (window.matchMedia("(pointer: coarse)").matches) inputRef.current?.blur()
    if (q === submitted) {
      if (current && "error" in current) setRetry((r) => r + 1)
      return
    }
    const url = new URL(window.location.href)
    url.searchParams.set("q", q)
    window.history.pushState(null, "", url)
  }

  const current = fetched && fetched.key === fetchKey ? fetched : null
  const items = cachedPool ?? (current && "items" in current ? current.items : null)

  const openScanner = guard(locationGuard(() => setScannerOpen(true)))
  const openProduct = guard((id: string, initial?: ProductDetail) =>
    setSelected({ id, initial: initial ?? items?.find((p) => p.productId === id) })
  )

  const state: ResultsState =
    gate === "auth"
      ? { kind: "gate", gate: "auth", onResolve: () => loginDialog.open() }
      : gate === "location"
        ? { kind: "gate", gate: "location", onResolve: () => locationDialog.open() }
        : items
          ? { kind: "ok", items }
          : current && "error" in current
            ? {
                kind: "error",
                rateLimited: current.error === "rate_limited",
                onRetry: () => setRetry((r) => r + 1),
              }
            : { kind: "loading" }

  const field = (variant: "hero" | "toolbar") => (
    <SearchField
      variant={variant}
      value={draft.for === submitted ? draft.value : submitted}
      onValueChange={(value) => setDraft({ for: submitted, value })}
      onSubmit={search}
      onPickProduct={(p) => openProduct(p.productId, p)}
      onScan={openScanner}
      suggestionsEnabled={isAuthenticated && hasLocation}
      inputRef={inputRef}
      autoFocus={variant === "hero"}
      className={
        variant === "toolbar" ? "@2xl/search:w-full @2xl/search:max-w-lg" : undefined
      }
    />
  )

  return (
    <>
      {hasQuery ? (
        <div className="@container/search mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-6">
          <header className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-4">
              <h1 className="text-2xl font-medium tracking-tight text-balance">
                Ürün Ara
              </h1>
              <LocationButton />
            </div>
            <p className="text-sm text-muted-foreground">
              Ürün adı ya da barkodla 7 marketin güncel fiyatını karşılaştır.
            </p>
          </header>
          <SearchResults
            query={submitted}
            state={state}
            field={field("toolbar")}
            onSelect={(id) => openProduct(id)}
          />
        </div>
      ) : (
        <SearchIdle field={field("hero")} onSearch={search} />
      )}

      <ResponsiveDialog
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open) setSelected(null)
        }}
      >
        <ResponsiveDialogContent>
          {selected && (
            <ProductDetailPanel
              key={selected.id}
              productId={selected.id}
              initial={selected.initial}
            />
          )}
        </ResponsiveDialogContent>
      </ResponsiveDialog>

      <BarcodeScannerDialog
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        onDetected={(barcode) => {
          setScannerOpen(false)
          search(barcode)
        }}
      />
    </>
  )
}

function LocationButton() {
  const guard = useRequireAuth()
  const { location } = useUserLocation()
  const label = location ? location.label || "Haritadan" : "Konum seç"

  return (
    <Button
      variant="outline"
      size="sm"
      className="min-w-0 max-w-48"
      onClick={guard(() => locationDialog.open())}
    >
      <RiMapPin2Line className="text-muted-foreground" />
      <span className="truncate">{label}</span>
    </Button>
  )
}
