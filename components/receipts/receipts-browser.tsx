"use client"

import * as React from "react"
import Link from "next/link"
import { AnimatePresence, motion } from "motion/react"
import {
  RiArrowDownLine,
  RiArrowRightLine,
  RiCloseLine,
  RiFilter3Line,
  RiSearchLine,
  RiSparklingLine,
} from "@remixicon/react"
import { Card, CardContent } from "@/components/ui/card"
import { toast } from "@/components/ui/sonner"

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { MarketCell } from "@/components/market-cell"
import { RecordListCard } from "@/components/records/record-list-card"
import { RecordRowActions } from "@/components/records/record-row-actions"
import { ShareRecordDialog } from "@/components/records/share-record-dialog"
import { useMediaQuery } from "@/hooks/use-media-query"
import { isReceiptStaleByDate } from "@/lib/receipt-staleness"
import { formatMarketName } from "@/lib/markets/registry"
import {
  RECEIPT_SORTS,
  type ReceiptSort,
  DEFAULT_RECEIPT_SORT,
} from "@/lib/receipt-sort"
import {
  type ReceiptListItem,
  deleteReceipt,
  deleteReceipts,
  listReceiptsPaginated,
  searchReceipts,
} from "@/lib/actions/receipts"
import { formatDateShort, formatTL } from "@/lib/format"

/** Fişe ad verilmemişse (eski kayıtlar) market + tarihten türet. */
function receiptLabel(r: ReceiptListItem): string {
  if (r.name?.trim()) return r.name.trim()
  return `${formatMarketName(r.marketName) ?? "Fiş"} · ${formatDateShort(
    r.purchaseDate ?? r.createdAt,
  )}`
}

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = React.useState(value)
  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(value), delay)
    return () => clearTimeout(t)
  }, [value, delay])
  return debounced
}

type Props = {
  initial: ReceiptListItem[]
  initialHasMore: boolean
}

export function ReceiptsBrowser({ initial, initialHasMore }: Props) {
  const [items, setItems] = React.useState<ReceiptListItem[]>(initial)

  // ── Infinite scroll state ──
  const [hasMore, setHasMore] = React.useState(initialHasMore)
  const [loadingMore, setLoadingMore] = React.useState(false)
  const loadingRef = React.useRef(false)
  const sentinelRef = React.useRef<HTMLDivElement>(null)

  // ── Sıralama ── Sunucu tarafında uygulanır (infinite scroll ile tutarlı).
  const [sort, setSort] = React.useState<ReceiptSort>(DEFAULT_RECEIPT_SORT)
  const listGen = React.useRef(0)

  // Arama: boş sorgu → null (tam listeyi göster). Doluysa server sonuçları.
  const [query, setQuery] = React.useState("")
  const debouncedQuery = useDebounced(query, 300)
  const [searchResults, setSearchResults] = React.useState<
    ReceiptListItem[] | null
  >(null)
  const [searchLoading, setSearchLoading] = React.useState(false)
  const reqId = React.useRef(0)

  // Seçim modu (toplu işlem).
  const [selecting, setSelecting] = React.useState(false)
  const [selected, setSelected] = React.useState<Set<string>>(new Set())

  // Diyalog hedefleri.
  const [singleDeleteTarget, setSingleDeleteTarget] =
    React.useState<ReceiptListItem | null>(null)
  const [bulkDeleteOpen, setBulkDeleteOpen] = React.useState(false)
  const [deletePending, setDeletePending] = React.useState(false)
  // Paylaş: kapanış animasyonu boyunca hedef yerinde kalsın diye açıklık ayrı.
  const [shareTarget, setShareTarget] = React.useState<ReceiptListItem | null>(
    null
  )
  const [shareOpen, setShareOpen] = React.useState(false)

  const displayed = searchResults ?? items
  const isSearchActive = debouncedQuery.trim().length > 0
  const isEmpty = items.length === 0 && !isSearchActive

  // ── Infinite scroll: sonraki sayfayı yükle ──
  const loadMore = React.useCallback(async () => {
    if (loadingRef.current || !hasMore) return
    loadingRef.current = true
    setLoadingMore(true)
    const gen = listGen.current
    try {
      const { items: next, hasMore: more } = await listReceiptsPaginated(
        items.length,
        sort,
      )
      if (listGen.current !== gen) return
      setItems((prev) => {
        const existingIds = new Set(prev.map((c) => c.id))
        const fresh = next.filter((c) => !existingIds.has(c.id))
        return [...prev, ...fresh]
      })
      setHasMore(more)
    } catch {
      if (listGen.current === gen) toast.error("Fişler yüklenemedi.")
    } finally {
      if (listGen.current === gen) {
        loadingRef.current = false
        setLoadingMore(false)
      }
    }
  }, [hasMore, items.length, sort])

  // IntersectionObserver: sentinel görünür olunca sonraki sayfayı yükle.
  React.useEffect(() => {
    const el = sentinelRef.current
    if (!el || !hasMore || isSearchActive) return
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadMore()
      },
      { rootMargin: "200px" },
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [hasMore, isSearchActive, loadMore])

  // ── Sıralama değişimi ── Ana listeyi sıfırdan, yeni sıralamayla yükle.
  const didMountSort = React.useRef(false)
  React.useEffect(() => {
    if (!didMountSort.current) {
      didMountSort.current = true
      return
    }
    const gen = ++listGen.current
    loadingRef.current = true
    setLoadingMore(true)
    listReceiptsPaginated(0, sort)
      .then(({ items: fresh, hasMore: more }) => {
        if (listGen.current !== gen) return
        setItems(fresh)
        setHasMore(more)
      })
      .catch(() => {
        if (listGen.current === gen) toast.error("Fişler yüklenemedi.")
      })
      .finally(() => {
        if (listGen.current === gen) {
          loadingRef.current = false
          setLoadingMore(false)
        }
      })
  }, [sort])

  // ── Arama efekti ── stale yanıtları reqId ile ele (son istek kazanır).
  React.useEffect(() => {
    const q = debouncedQuery.trim()
    if (!q) return

    const id = ++reqId.current
    searchReceipts(q, sort)
      .then((res) => {
        if (reqId.current !== id) return
        setSearchResults(res)
        setSearchLoading(false)
      })
      .catch(() => {
        if (reqId.current !== id) return
        setSearchResults([])
        setSearchLoading(false)
        toast.error("Arama başarısız oldu.")
      })
  }, [debouncedQuery, sort])

  // Silme sonrası yüklü liste boşaldıysa ama sunucuda daha fazlası varsa ilk
  // sayfayı yeniden yükle — sentinel görünmediği için liste aksi halde takılır.
  const reloadFirstPage = React.useCallback(() => {
    const gen = ++listGen.current
    loadingRef.current = true
    setLoadingMore(true)
    listReceiptsPaginated(0, sort)
      .then(({ items: fresh, hasMore: more }) => {
        if (listGen.current !== gen) return
        setItems(fresh)
        setHasMore(more)
      })
      .catch(() => {
        if (listGen.current === gen) toast.error("Fişler yüklenemedi.")
      })
      .finally(() => {
        if (listGen.current === gen) {
          loadingRef.current = false
          setLoadingMore(false)
        }
      })
  }, [sort])

  // ── Mutasyon yardımcısı ── items + searchResults senkron.
  const applyRemove = React.useCallback((ids: string[]) => {
    const idSet = new Set(ids)
    setItems((prev) => prev.filter((c) => !idSet.has(c.id)))
    setSearchResults((prev) =>
      prev ? prev.filter((c) => !idSet.has(c.id)) : prev,
    )
  }, [])

  // ── Seçim ──
  const displayedIds = React.useMemo(
    () => displayed.map((c) => c.id),
    [displayed],
  )
  const allDisplayedSelected =
    displayedIds.length > 0 && displayedIds.every((id) => selected.has(id))

  const toggleSelect = React.useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const enterSelect = React.useCallback((id?: string) => {
    setSelecting(true)
    if (id) setSelected(new Set([id]))
  }, [])

  const exitSelect = React.useCallback(() => {
    setSelecting(false)
    setSelected(new Set())
  }, [])

  const toggleSelectAll = React.useCallback(() => {
    setSelected((prev) => {
      const allSelected =
        displayedIds.length > 0 && displayedIds.every((id) => prev.has(id))
      if (allSelected) {
        const next = new Set(prev)
        for (const id of displayedIds) next.delete(id)
        return next
      }
      return new Set([...prev, ...displayedIds])
    })
  }, [displayedIds])

  // ── Tekil silme ──
  const handleSingleDelete = async () => {
    if (!singleDeleteTarget) return
    setDeletePending(true)
    try {
      await deleteReceipt(singleDeleteTarget.id)
      applyRemove([singleDeleteTarget.id])
      setSingleDeleteTarget(null)
      toast.success("Fiş silindi.")
      if (!isSearchActive && hasMore && items.length <= 1) reloadFirstPage()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Fiş silinemedi.")
    } finally {
      setDeletePending(false)
    }
  }

  // ── Toplu silme ── server-first (güvenli): önce sil, sonra UI'dan kaldır.
  const handleBulkDelete = async () => {
    const ids = Array.from(selected)
    if (ids.length === 0) {
      setBulkDeleteOpen(false)
      return
    }
    setDeletePending(true)
    try {
      const { deleted } = await deleteReceipts(ids)
      const idSet = new Set(ids)
      const remaining = items.filter((c) => !idSet.has(c.id))
      applyRemove(ids)
      exitSelect()
      setBulkDeleteOpen(false)
      toast.success(
        deleted === 1 ? "1 fiş silindi." : `${deleted} fiş silindi.`,
      )
      if (!isSearchActive && hasMore && remaining.length === 0) reloadFirstPage()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Fişler silinemedi.")
    } finally {
      setDeletePending(false)
    }
  }

  const selectedCount = selected.size

  // Mobilde seçim modundayken üst bar dar kalıyor; başlığı gizleyip aksiyonlara
  // tüm satırı bırakıyoruz. Desktop'ta başlık korunur.
  const isMobile = useMediaQuery("(max-width: 639px)")
  const showHeading = !(selecting && isMobile)

  return (
    <div className="space-y-5">
      {/* Başlık + aksiyonlar */}
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2 sm:gap-4">
          <AnimatePresence initial={false} mode="popLayout">
            {showHeading ? (
              <motion.h1
                key="fis-gecmisi-title"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18, ease: "easeOut" }}
                className="text-2xl font-medium tracking-tight text-balance"
              >
                Fişlerim
              </motion.h1>
            ) : null}
          </AnimatePresence>
          {isEmpty ? null : selecting ? (
            <div className="flex w-full items-center justify-between gap-1.5 sm:w-auto sm:justify-end">
              <span className="shrink-0 text-sm text-muted-foreground">
                {selectedCount} seçildi
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={toggleSelectAll}
                  disabled={displayedIds.length === 0}
                >
                  {allDisplayedSelected ? "Seçimi Kaldır" : "Tümünü Seç"}
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setBulkDeleteOpen(true)}
                  disabled={selectedCount === 0}
                >
                  Sil
                </Button>
                <Button variant="ghost" size="sm" onClick={exitSelect}>
                  Vazgeç
                </Button>
              </div>
            </div>
          ) : (
            <Button
              variant="outline"
              size="sm"
              onClick={() => enterSelect()}
              disabled={displayed.length === 0}
            >
              Fişleri Seç
            </Button>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          Yüklediğin fişleri ve potansiyel tasarruflarını tek yerden takip et.
        </p>
      </div>

      {isEmpty ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <div className="rounded-full bg-secondary p-3 text-primary">
              <RiSparklingLine className="size-5" />
            </div>
            <h2 className="text-base font-medium">Henüz fiş kaydetmedin</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              Asistan&apos;a market fişinin fotoğrafını yükle. Sana ne kadar
              tasarruf edebileceğini hesaplayıp burada saklayalım.
            </p>
            <Button variant="default" asChild className="mt-2">
              <Link href="/asistan">Asistan&apos;a git</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          {/* Arama + sıralama */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <RiSearchLine className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="search"
                inputMode="search"
                value={query}
                onChange={(e) => {
                  const val = e.target.value
                  setQuery(val)
                  if (!val.trim()) {
                    reqId.current++
                    setSearchResults(null)
                    setSearchLoading(false)
                  } else {
                    setSearchLoading(true)
                  }
                }}
                placeholder="Fişlerde ara…"
                aria-label="Fişlerde ara"
                maxLength={100}
                className="h-9 pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden"
              />
              <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center">
                {searchLoading ? (
                  <Spinner className="size-4 text-muted-foreground" />
                ) : query ? (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => {
                      setQuery("")
                      reqId.current++
                      setSearchResults(null)
                      setSearchLoading(false)
                    }}
                    aria-label="Aramayı temizle"
                  >
                    <RiCloseLine className="size-4" />
                  </Button>
                ) : null}
              </div>
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-lg"
                  aria-label="Sırala"
                  className="text-muted-foreground"
                >
                  <RiFilter3Line className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-48">
                <DropdownMenuLabel>Sırala</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={sort}
                  onValueChange={(v) => setSort(v as ReceiptSort)}
                >
                  {RECEIPT_SORTS.map((opt) => (
                    <DropdownMenuRadioItem key={opt.value} value={opt.value}>
                      <span className="flex items-center gap-1">
                        {opt.prefix}
                        <RiArrowRightLine
                          className="size-3.5 text-muted-foreground"
                          aria-hidden
                        />
                        {opt.suffix}
                      </span>
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* Liste / sonuç durumları */}
          {displayed.length === 0 ? (
            isSearchActive ? (
              <Card>
                <CardContent className="px-6 py-12 text-center text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">
                    “{debouncedQuery.trim()}”
                  </span>{" "}
                  için sonuç bulunamadı.
                </CardContent>
              </Card>
            ) : null
          ) : (
            <div>
              {/* Bkz. baskets-browser: tek satır kartı, iki bant, her bantta
                  tek esneyen öğe. Fişte alt bant iki market taşır — fişteki
                  market ve bugünkü en ucuz alternatif. */}
              <ul className="space-y-2">
                {displayed.map((r) => {
                  const isStale = isReceiptStaleByDate(r.purchaseDate)
                  const savings =
                    !isStale && r.potentialSavingsTL
                      ? Number(r.potentialSavingsTL)
                      : 0
                  const label = receiptLabel(r)
                  return (
                    <RecordListCard
                      key={r.id}
                      href={`/fis-gecmisi/${r.id}`}
                      title={label}
                      selecting={selecting}
                      selected={selected.has(r.id)}
                      selectLabel={`${label} seç`}
                      onToggleSelect={() => toggleSelect(r.id)}
                      primary={
                        <>
                          {savings > 0 ? (
                            <Badge variant="success">
                              <RiArrowDownLine data-icon="inline-start" aria-hidden />
                              {formatTL(savings)}
                              <span className="max-sm:sr-only">tasarruf</span>
                            </Badge>
                          ) : null}
                          <span className="text-sm font-medium">
                            {r.totalAmount
                              ? formatTL(Number(r.totalAmount))
                              : "—"}
                          </span>
                        </>
                      }
                      meta={
                        <>
                          <MarketCell
                            name={r.marketName}
                            emptyLabel="Market okunamadı"
                            // Dar ekranda en ucuz market tam görünsün; fişin marketi başlıkta zaten var.
                            nameClassName={r.bestSingleMarket ? "max-sm:sr-only" : undefined}
                            size="xs"
                            clickable={false}
                            className="min-w-0 font-medium text-foreground"
                          />
                          {r.bestSingleMarket ? (
                            <>
                              <RiArrowRightLine
                                aria-hidden
                                className="size-3.5 shrink-0 text-muted-foreground/60"
                              />
                              <span className="sr-only">bugün en ucuz:</span>
                              <span className="flex min-w-0 items-center gap-1.5">
                                <MarketCell
                                  name={r.bestSingleMarket}
                                  size="xs"
                                  clickable={false}
                                  className="min-w-0 font-medium text-foreground"
                                />
                                {r.bestSingleTotal ? (
                                  <span className="shrink-0 text-foreground">
                                    {formatTL(Number(r.bestSingleTotal))}
                                  </span>
                                ) : null}
                              </span>
                            </>
                          ) : null}
                        </>
                      }
                      metaTrailing={formatDateShort(
                        r.purchaseDate ?? r.createdAt,
                      )}
                      actions={
                        <RecordRowActions
                          label="Fiş eylemleri"
                          onSelect={() => enterSelect(r.id)}
                          onShare={() => {
                            setShareTarget(r)
                            setShareOpen(true)
                          }}
                          onDelete={() => setSingleDeleteTarget(r)}
                        />
                      }
                    />
                  )
                })}
              </ul>
              {/* Infinite scroll sentinel */}
              {hasMore && !isSearchActive ? (
                <div ref={sentinelRef} className="flex justify-center py-4">
                  {loadingMore ? (
                    <Spinner className="size-5 text-muted-foreground" />
                  ) : null}
                </div>
              ) : null}
            </div>
          )}
        </>
      )}

      {shareTarget ? (
        <ShareRecordDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          kind="receipt"
          recordId={shareTarget.id}
          title={receiptLabel(shareTarget)}
          hasImage={shareTarget.hasImage}
        />
      ) : null}

      {/* Tekil silme onayı */}
      <AlertDialog
        open={!!singleDeleteTarget}
        onOpenChange={(o) => {
          if (!o && !deletePending) setSingleDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Fiş silinsin mi?</AlertDialogTitle>
            <AlertDialogDescription>
              {singleDeleteTarget
                ? `“${receiptLabel(singleDeleteTarget)}” fişi ve içindeki kalemler kalıcı olarak silinecek. Bu işlem geri alınamaz.`
                : "Bu fiş ve içindeki kalemler kalıcı olarak silinecek. Bu işlem geri alınamaz."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletePending}>Vazgeç</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                void handleSingleDelete()
              }}
              disabled={deletePending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletePending ? "Siliniyor..." : "Sil"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Toplu silme onayı */}
      <AlertDialog
        open={bulkDeleteOpen}
        onOpenChange={(o) => {
          if (!o && !deletePending) setBulkDeleteOpen(false)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {selectedCount === 1
                ? "Fiş silinsin mi?"
                : `${selectedCount} fiş silinsin mi?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {selectedCount === 1
                ? "Seçili fiş ve içindeki kalemler kalıcı olarak silinecek."
                : `Seçili ${selectedCount} fiş ve içindeki kalemler kalıcı olarak silinecek.`}{" "}
              Bu işlem geri alınamaz.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletePending}>Vazgeç</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault()
                void handleBulkDelete()
              }}
              disabled={deletePending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletePending ? (
                <>
                  <Spinner className="size-3.5" />
                  Siliniyor...
                </>
              ) : (
                `${selectedCount} fişi sil`
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
