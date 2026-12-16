"use client"

import * as React from "react"
import { useSearchParams } from "next/navigation"

import { BarcodeScannerDialog } from "@/components/barcode-scanner-dialog"
import { SearchField } from "@/components/product-search/search-field"
import { SearchIdle } from "@/components/product-search/search-idle"
import {
  SearchResults,
  type ResultsState,
} from "@/components/product-search/search-results"
import { useCurrentUser } from "@/components/providers/session-provider"
import { useFrozenViewportHeight } from "@/lib/hooks/use-frozen-viewport-height"
import { useRequireAuth } from "@/lib/hooks/use-require-auth"
import { useRequireLocation } from "@/lib/hooks/use-require-location"
import type { ProductDetail } from "@/lib/products/types"
import { useUserLocation } from "@/lib/stores/location"
import { locationDialog } from "@/lib/stores/location-dialog"
import { loginDialog } from "@/lib/stores/login-dialog"
import { recentSearches } from "@/lib/stores/recent-searches"
import { searchBackdrop } from "@/lib/stores/search-backdrop"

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
export function ProductSearchPage({
  initialQuery = "",
  idleFooter,
}: {
  initialQuery?: string
  idleFooter?: React.ReactNode
}) {
  const submitted = clampQuery(useSearchParams().get("q"))
  const hasQuery = submitted.length >= 2

  const [draft, setDraft] = React.useState({
    for: submitted,
    value: clampQuery(initialQuery) || submitted,
  })
  if (draft.for !== submitted) setDraft({ for: submitted, value: submitted })

  const [scannerOpen, setScannerOpen] = React.useState(false)
  const [retry, setRetry] = React.useState(0)
  const [fetched, setFetched] = React.useState<Fetched | null>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  // Sayfa düzeyinde: zemin sonuç ekranında da aynı boyda kalsın.
  useFrozenViewportHeight()

  const guard = useRequireAuth()
  const locationGuard = useRequireLocation()
  const { isAuthenticated, loading: sessionLoading, displayUser } = useCurrentUser()
  // useRequireAuth ile aynı: /api/me beklenirken snapshot'taki kullanıcıya güven.
  const effectivelyAuthed = isAuthenticated || (sessionLoading && displayUser !== null)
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

  // autoFocus yerine: mobilde açılışta klavye fırlamasın, sayfa alana kaymasın.
  React.useEffect(() => {
    if (hasQuery || window.matchMedia("(pointer: coarse)").matches) return
    inputRef.current?.focus({ preventScroll: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- yalnız ilk açılışta
  }, [])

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

  const go = (q: string, url: URL) => {
    if (q === submitted) {
      if (current && "error" in current) setRetry((r) => r + 1)
      return
    }
    window.history.pushState(null, "", url)
  }

  // Kapı sonuç ekranına geçmeden açılır; misafir girişten sonra bu aramaya döner.
  const search = (raw: string) => {
    const q = clampQuery(raw)
    if (q.length < 2) return
    if (window.matchMedia("(pointer: coarse)").matches) inputRef.current?.blur()
    const url = new URL(window.location.href)
    url.searchParams.set("q", q)
    if (!effectivelyAuthed) return loginDialog.open(`${url.pathname}${url.search}`)
    locationGuard(go)(q, url)
  }

  const current = fetched && fetched.key === fetchKey ? fetched : null
  const items = cachedPool ?? (current && "items" in current ? current.items : null)

  const openScanner = guard(locationGuard(() => setScannerOpen(true)))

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

  const backdropMode = !hasQuery ? "idle" : state.kind === "loading" ? "loading" : "settled"
  React.useEffect(() => searchBackdrop.setMode(backdropMode), [backdropMode])
  React.useEffect(() => () => searchBackdrop.setMode("idle"), [])

  const field = (variant: "hero" | "toolbar") => (
    <SearchField
      variant={variant}
      value={draft.for === submitted ? draft.value : submitted}
      onValueChange={(value) => {
        setDraft({ for: submitted, value })
        searchBackdrop.stir()
      }}
      onSubmit={search}
      onPickProduct={(p) => search(p.name)}
      onScan={openScanner}
      suggestionsEnabled={isAuthenticated && hasLocation}
      inputRef={inputRef}
      className={
        variant === "toolbar" ? "@2xl/search:w-full @2xl/search:max-w-lg" : undefined
      }
    />
  )

  return (
    <>
      {hasQuery ? (
        // md:pt-22: masaüstünde header akış dışında (ana sayfadaki gibi).
        <div className="@container/search mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-6 md:pt-22">
          <header className="flex flex-col gap-1">
            {/* Küçük etiket başlığın dikey ortasında: taban çizgisinde aşağıda kalıyordu. */}
            <div className="flex items-center justify-between gap-4">
              <h1 className="shrink-0 text-2xl font-medium tracking-tight">Ürün Ara</h1>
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
          />
        </div>
      ) : (
        <>
          <SearchIdle field={field("hero")} onSearch={search} />
          {idleFooter}
        </>
      )}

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
    <button
      type="button"
      onClick={guard(() => locationDialog.open())}
      // Uzun adres: üst sınırda üç noktayla kesilir, tamamı ipucunda.
      title={label}
      aria-label={location ? `Konum: ${label}. Değiştir` : "Konum seç"}
      className="min-w-0 max-w-[min(18rem,55%)] rounded-sm text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
    >
      {/* Çizgi metnin tam boyunda: text-decoration noktalı çizgide kısa kesiliyordu. */}
      <span className="block truncate border-b border-dotted border-current pb-px">{label}</span>
    </button>
  )
}
