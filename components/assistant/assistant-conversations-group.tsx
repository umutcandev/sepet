"use client"

import * as React from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/sonner"
import { AnimatePresence, motion } from "motion/react"
import {
  RiArrowDownSLine,
  RiDeleteBinLine,
  RiHistoryLine,
  RiMoreLine,
  RiPencilLine,
  RiShareBoxLine,
  RiStarLine,
  RiStarOffLine,
} from "@remixicon/react"
import { ClientLogo } from "@/components/mcp/client-logo"

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { SidebarGroupLink } from "@/components/sidebar-group-link"
import { HistoryViewMenu } from "@/components/assistant/history-view-menu"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { ShareConversationDialog } from "@/components/assistant/share-conversation-dialog"
import {
  ConversationDeleteDialog,
  ConversationRenameDialog,
} from "@/components/assistant/conversation-action-dialogs"
import { setConversationStarred } from "@/lib/actions/conversations"
import {
  assistantConversations,
  useAssistantConversations,
  useAssistantConversationsHydrated,
} from "@/lib/stores/assistant-conversations"
import { useAssistantTitle } from "@/lib/stores/assistant-title"
import { historyView, useHistoryView } from "@/lib/stores/history-view"
import { arrangeHistory } from "@/lib/assistant/history-view"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import {
  DEFAULT_CONVERSATION_STATUS,
  type ConversationStatus,
} from "@/lib/assistant/conversation-status"
import { cn } from "@/lib/utils"

// "Onay bekliyor" — kullanıcının bir aksiyonunu (Onayla) bekleyen, henüz
// tamamlanmamış sohbet. Kesik çizgili daire (draft).
function AwaitingIcon({ className }: { className?: string }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle
        cx="8"
        cy="8"
        r="7.25"
        stroke="currentColor"
        fill="none"
        strokeWidth="1.5"
        strokeDasharray="3 3.4"
      />
    </svg>
  )
}

// "Tamamlandı" — karşılaştırma/optimizasyon çalışmış, terminal sonuca ulaşmış
// sohbet. currentColor: mürekkebi ConversationStateIcon veriyor.
function CompletedIcon({ className }: { className?: string }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M2.98327 10.6318L2.8914 10.4028L2.73103 10.2153C1.94229 9.29322 1.5 8.18175 1.5 7C1.5 4.14431 4.21574 1.5 8 1.5C11.7843 1.5 14.5 4.14431 14.5 7C14.5 9.85569 11.7843 12.5 8 12.5C7.61994 12.5 7.24851 12.4724 6.88809 12.4196L6.22471 12.3226L5.70994 12.7521C5.33961 13.0611 4.87888 13.3835 4.32918 13.6584C4.01409 13.8159 3.69637 13.9446 3.38773 14.0495C3.4564 13.7131 3.5 13.3588 3.5 13C3.5 12.1045 3.22909 11.2445 2.98327 10.6318ZM1 16C1 16 1.76096 16 2.8135 15.7653C3.46733 15.6195 4.23366 15.3832 5 15C5.66881 14.6656 6.22579 14.2753 6.67094 13.9038C7.10321 13.9671 7.54721 14 8 14C12.4183 14 16 10.866 16 7C16 3.13401 12.4183 0 8 0C3.58172 0 0 3.13401 0 7C0 8.57152 0.591845 10.0221 1.59114 11.1903C1.80733 11.7292 2 12.3826 2 13C2 13.4808 1.88317 13.9834 1.72937 14.4367C1.43322 15.3097 1 16 1 16ZM4.5 8C3.94772 8 3.5 7.55228 3.5 7C3.5 6.44772 3.94772 6 4.5 6C5.05228 6 5.5 6.44772 5.5 7C5.5 7.55228 5.05228 8 4.5 8ZM7 7C7 7.55228 7.44772 8 8 8C8.55228 8 9 7.55228 9 7C9 6.44772 8.55229 6 8 6C7.44772 6 7 6.44772 7 7ZM11.5 8C10.9477 8 10.5 7.55228 10.5 7C10.5 6.44772 10.9477 6 11.5 6C12.0523 6 12.5 6.44772 12.5 7C12.5 7.55228 12.0523 8 11.5 8Z"
        fill="currentColor"
      />
    </svg>
  )
}

// "İşleniyor" — prompt gönderildi, title/araştırma stream ediliyor. Üç noktanın
// sırayla yanıp söndüğü typing animasyonu. 16x16 ikon kutusuna ortalanır.
function TypingDots({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex size-4 items-center justify-center gap-[2px]",
        className
      )}
      aria-hidden="true"
    >
      <span className="conv-typing-dot size-[3px] rounded-full bg-current" />
      <span className="conv-typing-dot size-[3px] rounded-full bg-current" />
      <span className="conv-typing-dot size-[3px] rounded-full bg-current" />
    </span>
  )
}

function ConversationStateIcon({
  status,
  streaming,
  client,
}: {
  status: ConversationStatus
  streaming?: boolean
  /** MCP istemcisinden geldiyse görünen adı. */
  client?: string | null
}) {
  const { icon, label } = streaming
    ? { icon: <TypingDots />, label: "İşleniyor…" }
    : client
      ? {
          icon: <ClientLogo name={client} fallback="plug" />,
          label: `${client} üzerinden`,
        }
      : status === "completed"
        ? { icon: <CompletedIcon />, label: "Tamamlanmış sohbet" }
        : { icon: <AwaitingIcon />, label: "Onay bekliyor" }

  return (
    <Tooltip delayDuration={200}>
      <TooltipTrigger asChild>
        {/* Eskiden currentColor'ın (sidebar metni) %50'siydi: doğru ağırlıkta
            ama kahverengi metin krem zeminle karışınca kroma düşüyor, ikon nötr
            griye iniyordu (#9C8C7F). Mürekkep artık `--muted-foreground`, yani
            paletin kendi sıcak tonu; /70 aynı solukluğu sıcaklığı kaybetmeden
            veriyor. */}
        <span className="flex shrink-0 items-center justify-center text-muted-foreground/70">
          {icon}
        </span>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

export type ConversationListItem = {
  id: string
  title: string
  updatedAt: Date | string
  pending?: boolean
  // Kullanıcının sabitlediği sohbet (server'dan gelir).
  starred?: boolean
  // Kalıcı sidebar durumu (server'dan gelir). Eksikse "awaiting" varsayılır.
  status?: ConversationStatus
  // MCP istemcisinden (ChatGPT, Claude, OpenCode…) gelen sohbette istemci adı.
  clientName?: string | null
  // Yalnızca istemci tarafı: bu sohbet şu an bu sekmede stream ediliyor mu?
  // (üç nokta animasyonu). Server'a gönderilmez, kalıcı değildir.
  streaming?: boolean
}

type Props = {
  conversations: ConversationListItem[]
}

/**
 * Kaydırma kabını ölçer ve yalnızca gerçekten kaydırılabilir olduğunda hangi
 * kenarın fade'leneceğini bildirir: top → yukarı, bottom → aşağı kaydırılacak
 * içerik varsa. İçerik kab'ı (firstElementChild) ve kabın kendisi
 * ResizeObserver ile izlenir; öğe ekle/çıkar veya sidebar yeniden boyutlanınca
 * otomatik yeniden ölçülür.
 */
function useScrollFade() {
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const [fade, setFade] = React.useState({ top: false, bottom: false })

  const measure = React.useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const { scrollTop, scrollHeight, clientHeight } = el
    const max = scrollHeight - clientHeight
    const canScroll = max > 1
    const top = canScroll && scrollTop > 1
    const bottom = canScroll && scrollTop < max - 1
    setFade((prev) =>
      prev.top === top && prev.bottom === bottom ? prev : { top, bottom }
    )
  }, [])

  React.useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    measure()
    el.addEventListener("scroll", measure, { passive: true })
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => {
      el.removeEventListener("scroll", measure)
      ro.disconnect()
    }
  }, [measure])

  return { scrollRef, measure, fade }
}

// Sidebar'da gösterilecek azami öğe sayıları. Tamamına /sohbetler'den erişilir.
const SIDEBAR_HISTORY_LIMIT = 10
const SIDEBAR_STARRED_LIMIT = 8

// Daraltılmış rayda (collapsible=icon) sohbet listesi anlamını yitirir:
// satırların tek görünür parçası durum ikonu kalır ve on satır aynı daireye
// iner. Ana gezinme ikonlarının aksine burada tooltip de kurtarmaz — hangi
// sohbetin hangisi olduğu ancak balon açılınca anlaşılırdı. Listeler gizlenir;
// geçmişin yerini tek bir satır alır (RailHistoryLink).
const HIDE_ON_RAIL = "group-data-[collapsible=icon]:hidden"

/**
 * Geçmiş sohbet listesinin daraltılmış raydaki karşılığı: tek satır, /sohbetler.
 *
 * Kendi `SidebarGroup`'unda duruyor — grubun `p-2`'si ana gezinme bloğuyla
 * arasına görünür bir boşluk koyuyor, yani ray "gezinme" ve "sohbetler" diye
 * okunmaya devam ediyor. Favoriler'in raydaki karşılığı YOK: sabitlenmiş
 * sohbetler tanım gereği tek tek seçilmiş öğeler, tek bir ikona indirgenemez.
 *
 * `/sohbetler`e giden ikinci yol olması sorun değil; genişletilmiş sidebar'da
 * da hem gezinmedeki "Sohbetler" hem listedeki "Daha fazla göster" oraya
 * gidiyor. Ayırt edici olan ikon ve etiket: bu satır geçmişi temsil ediyor.
 */
function RailHistoryLink({ onNavigate }: { onNavigate: () => void }) {
  return (
    // `data-rail-link` + `mt-3`: bu satır ve blog'unki gezinme bloğundan
    // ayrılsın diye üstlerinde boşluk var, ama İKİSİ ART ARDA gelince aradaki
    // boşluk düşsün diye kendi aralarında sıfırlanıyor — kendinden önce başka
    // bir ray bağlantısı varsa marj kalkar. Bitişik kardeş (`+`) yerine genel
    // kardeş (`~`) kullanılıyor: aradaki gizli gruplar DOM'da duruyor.
    <SidebarGroup
      data-rail-link
      className="mt-3 hidden shrink-0 group-data-[collapsible=icon]:block [[data-rail-link]_~_&]:mt-0"
    >
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Geçmiş Sohbetler">
              <Link href="/sohbetler" onClick={onNavigate}>
                <RiHistoryLine />
                <span>Geçmiş Sohbetler</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

/**
 * Yıldız aç/kapa — store'da optimistik güncelle, server action başarısız olursa
 * geri al. Sıralamayı (updatedAt) değiştirmez.
 */
async function toggleConversationStar(c: ConversationListItem) {
  const next = !c.starred
  assistantConversations.setStarred(c.id, next)
  try {
    await setConversationStarred(c.id, next)
  } catch {
    assistantConversations.setStarred(c.id, !next)
    toast.error("İşlem başarısız oldu, tekrar dene.")
  }
}

// Hem "Yıldızlı" hem "Geçmiş Sohbetler" gruplarında kullanılan tek satır.
function ConversationRow({
  c,
  isActive,
  isMobile,
  onRename,
  onShare,
  onDelete,
  onNavigate,
}: {
  c: ConversationListItem
  isActive: boolean
  isMobile: boolean
  onRename: (c: ConversationListItem) => void
  onShare: (c: ConversationListItem) => void
  onDelete: (c: ConversationListItem) => void
  onNavigate: () => void
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        isActive={isActive}
        tooltip={c.pending ? undefined : c.title}
      >
        <Link href={`/asistan/${c.id}`} onClick={onNavigate}>
          <ConversationStateIcon
            status={c.status ?? DEFAULT_CONVERSATION_STATUS}
            streaming={c.streaming}
            client={c.clientName}
          />
          {c.pending ? (
            <Skeleton className="h-4 w-32" />
          ) : (
            <span className="truncate">{c.title}</span>
          )}
        </Link>
      </SidebarMenuButton>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <SidebarMenuAction showOnHover>
            <RiMoreLine />
            <span className="sr-only">Daha fazla</span>
          </SidebarMenuAction>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          side={isMobile ? "bottom" : "right"}
          align="start"
          className="w-auto min-w-44"
        >
          <DropdownMenuItem
            onSelect={(e) => {
              e.preventDefault()
              void toggleConversationStar(c)
            }}
          >
            {c.starred ? (
              <>
                <RiStarOffLine className="size-4" />
                Favorilerden çıkar
              </>
            ) : (
              <>
                <RiStarLine className="size-4" />
                Favorilere ekle
              </>
            )}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onRename(c)}>
            <RiPencilLine className="size-4" />
            Yeniden adlandır
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onShare(c)}>
            <RiShareBoxLine className="size-4" />
            Paylaş
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => onDelete(c)}>
            <RiDeleteBinLine className="size-4" />
            Sil
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  )
}

// Store hidrasyonundan önceki bekleme satırları. Sayı SIDEBAR_HISTORY_LIMIT ile
// aynı: hidrasyondan sonra gelen liste tam dolu olduğunda yer tutucu sayısı da
// birebir karşılık bulur, sidebar zıplamaz. Genişlikler kasten farklı: eşit
// uzunluktaki bloklar liste değil tablo gibi duruyordu.
const SKELETON_ROW_WIDTHS = [
  "w-32",
  "w-24",
  "w-28",
  "w-20",
  "w-30",
  "w-26",
  "w-32",
  "w-22",
  "w-28",
  "w-24",
] as const

function ConversationRowsSkeleton() {
  return (
    <SidebarMenu>
      {SKELETON_ROW_WIDTHS.map((w, i) => (
        <SidebarMenuItem key={i}>
          {/* SidebarMenuButton ile aynı kutu ölçüsü (h-8, px-2, gap-2) →
              gerçek satırlar geldiğinde liste yüksekliği zıplamaz. */}
          <div
            className="flex h-8 items-center gap-2 rounded-md px-2"
            aria-hidden
          >
            <Skeleton className="size-4 shrink-0 rounded-full" />
            <Skeleton className={cn("h-3.5", w)} />
          </div>
        </SidebarMenuItem>
      ))}
    </SidebarMenu>
  )
}

export function AssistantConversationsGroup({ conversations }: Props) {
  // Aktif id'yi router'dan değil assistant-title store'undan okuyoruz:
  // AssistantChat yeni sohbet başlatınca URL'yi `window.history.replaceState`
  // ile değiştiriyor (SSE stream'ini koparmamak için) → Next router bunu
  // görmediğinden `useParams().id` undefined kalıyor. Store, conversationId'yi
  // stream'in `data-conversation-id` event'inde ve sayfa cold-load'da
  // güncelliyor; replaceState URL'leriyle de uyumlu.
  const { conversationId } = useAssistantTitle()
  const activeId = conversationId
  const { isMobile, setOpenMobile } = useSidebar()

  // Stateful store. Mobilde sidebar `Sheet` içinde, kapalıyken DOM'dan
  // unmount oluyor → subscribe da unmount oluyor. Mutasyonları store kendisi
  // tutuyor (listener yokken state hâlâ güncelleniyor), sidebar tekrar
  // açıldığında snapshot olduğu gibi okunuyor. Hidrasyon AppShell
  // useEffect'inde yapılıyor — bkz. app-shell.tsx.
  const list = useAssistantConversations(conversations)
  const storeHydrated = useAssistantConversationsHydrated()
  const view = useHistoryView()

  const { scrollRef, measure, fade } = useScrollFade()
  // Liste uzunluğu değişince (yeni sohbet, silme, stream upsert) yeniden ölç —
  // ResizeObserver içerik yüksekliği değişimini yakalar, bu ek güvenliktir.
  React.useEffect(() => {
    measure()
  }, [list.length, measure])

  const [renameTarget, setRenameTarget] =
    React.useState<ConversationListItem | null>(null)
  const [deleteTarget, setDeleteTarget] =
    React.useState<ConversationListItem | null>(null)
  // Paylaş penceresi kapanırken (animasyon) hedef yerinde kalsın diye açıklık
  // ayrı tutulur.
  const [shareTarget, setShareTarget] =
    React.useState<ConversationListItem | null>(null)
  const [shareOpen, setShareOpen] = React.useState(false)
  const openShare = React.useCallback((c: ConversationListItem) => {
    setShareTarget(c)
    setShareOpen(true)
  }, [])

  const handleNavClick = React.useCallback(() => {
    if (isMobile) setOpenMobile(false)
  }, [isMobile, setOpenMobile])

  // ── Collapse states for sidebar groups ──
  const [favoritesCollapsed, setFavoritesCollapsed] = React.useState(false)
  const [historyCollapsed, setHistoryCollapsed] = React.useState(false)

  // Store hidrasyonu `/api/me` dönüşünde AppShell'de yapılıyor; o ana kadar
  // liste boş görünür. "Henüz sohbetin yok." yazıp saniyesinde sohbetleri
  // listelemek yerine bekleme durumunu iskeletle gösteriyoruz. Server'dan
  // dolu bir fallback geldiyse (SSR listesi) beklemeye gerek yok.
  if (!storeHydrated && list.length === 0) {
    return (
      <>
        {/* Gerçek "Geçmiş Sohbetler" grubuyla aynı kutu: min-h-0 flex-1 + kendi
            scroll kabı. 10 yer tutucu sidebar'a sığmazsa taşma yapmak yerine
            listede olduğu gibi kaydırılır. */}
        <SidebarGroup
          className={cn(
            "group/section flex min-h-0 flex-1 flex-col",
            HIDE_ON_RAIL
          )}
        >
          <SidebarGroupLabel>Geçmiş Sohbetler</SidebarGroupLabel>
          <SidebarGroupLink
            href="/sohbetler"
            label="Tüm sohbetler"
            onNavigate={handleNavClick}
            className="right-9"
          />
          <HistoryViewMenu />
          <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto pb-6">
            <SidebarGroupContent>
              <ConversationRowsSkeleton />
            </SidebarGroupContent>
          </div>
        </SidebarGroup>
        {/* Rayda iskelet yok: tek satırın yer tutucusu satırın kendisinden
            uzun sürmez, sohbet olsa da olmasa da hedefi aynı. */}
        <RailHistoryLink onNavigate={handleNavClick} />
      </>
    )
  }

  if (list.length === 0) {
    // Rayda satır YOK: boş bir geçmişe giden ikon yalnızca gürültü olurdu.
    return (
      <SidebarGroup className={HIDE_ON_RAIL}>
        <SidebarGroupLabel>Geçmiş Sohbetler</SidebarGroupLabel>
        <SidebarGroupContent>
          <p className="px-2 py-1 text-xs text-muted-foreground">
            Henüz sohbetin yok.
          </p>
        </SidebarGroupContent>
      </SidebarGroup>
    )
  }

  const starred = list.filter((c) => c.starred).slice(0, SIDEBAR_STARRED_LIMIT)
  const { sections, total } = arrangeHistory(list, view, SIDEBAR_HISTORY_LIMIT)
  const rows = sections.flatMap((s) => [
    ...(s.label ? [{ key: `label:${s.label}`, label: s.label }] : []),
    ...s.items.map((c) => ({ key: c.id, c })),
  ])

  return (
    <>
      {starred.length > 0 ? (
        <SidebarGroup className={cn("shrink-0", HIDE_ON_RAIL)}>
          <SidebarGroupLabel asChild>
            <button
              onClick={() => setFavoritesCollapsed((p) => !p)}
              className="flex w-full cursor-pointer items-center justify-start text-left"
            >
              <span className="inline-flex w-fit items-center gap-1.5 transition-colors hover:text-sidebar-foreground [&:hover>svg]:opacity-100">
                <span>Favoriler</span>
                <RiArrowDownSLine
                  className={cn(
                    "size-3.5 opacity-0 transition-[opacity,rotate] duration-200",
                    favoritesCollapsed && "-rotate-90"
                  )}
                />
              </span>
            </button>
          </SidebarGroupLabel>
          <AnimatePresence initial={false}>
            {!favoritesCollapsed && (
              <SidebarGroupContent>
                <SidebarMenu>
                  {starred.map((c, i) => (
                    <motion.div
                      key={c.id}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.1, delay: i * 0.008 }}
                    >
                      <ConversationRow
                        c={c}
                        isActive={c.id === activeId}
                        isMobile={isMobile}
                        onRename={setRenameTarget}
                        onShare={openShare}
                        onDelete={setDeleteTarget}
                        onNavigate={handleNavClick}
                      />
                    </motion.div>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            )}
          </AnimatePresence>
        </SidebarGroup>
      ) : null}

      <SidebarGroup
        className={cn(
          "group/section flex min-h-0 flex-1 flex-col",
          HIDE_ON_RAIL
        )}
      >
        <SidebarGroupLabel asChild>
          <button
            onClick={() => setHistoryCollapsed((p) => !p)}
            className="flex w-full cursor-pointer items-center justify-start text-left"
          >
            <span className="inline-flex w-fit items-center gap-1.5 transition-colors hover:text-sidebar-foreground [&:hover>svg]:opacity-100">
              <span>Geçmiş Sohbetler</span>
              <RiArrowDownSLine
                className={cn(
                  "size-3.5 opacity-0 transition-[opacity,rotate] duration-200",
                  historyCollapsed && "-rotate-90"
                )}
              />
            </span>
          </button>
        </SidebarGroupLabel>
        <SidebarGroupLink
          href="/sohbetler"
          label="Tüm sohbetler"
          onNavigate={handleNavClick}
          className="right-9"
        />
        <HistoryViewMenu />
        <AnimatePresence initial={false}>
          {!historyCollapsed && (
            <div className="relative flex h-full min-h-0 flex-1 flex-col">
              <div
                ref={scrollRef}
                className="no-scrollbar h-full overflow-y-auto pb-6"
              >
                <SidebarGroupContent>
                  {total === 0 ? (
                    <p className="px-2 py-1 text-xs text-muted-foreground">
                      Bu filtreye uyan sohbet yok.{" "}
                      <Button
                        variant="link"
                        size="inline"
                        onClick={() => historyView.reset()}
                      >
                        Sıfırla
                      </Button>
                    </p>
                  ) : null}
                  <SidebarMenu>
                    {rows.map((r, i) => (
                      <motion.div
                        key={r.key}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.1, delay: i * 0.008 }}
                        className={
                          "c" in r
                            ? undefined
                            : "px-2 pt-3 pb-1 text-xs text-muted-foreground first:pt-1"
                        }
                      >
                        {"c" in r ? (
                          <ConversationRow
                            c={r.c}
                            isActive={r.c.id === activeId}
                            isMobile={isMobile}
                            onRename={setRenameTarget}
                            onShare={openShare}
                            onDelete={setDeleteTarget}
                            onNavigate={handleNavClick}
                          />
                        ) : (
                          r.label
                        )}
                      </motion.div>
                    ))}
                    {/* Limitten fazla eşleşme varsa /sohbetler'e yönlendiren satır. */}
                    {total > SIDEBAR_HISTORY_LIMIT ? (
                      <motion.div
                        key="more"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{
                          duration: 0.1,
                          delay: rows.length * 0.008,
                        }}
                      >
                        <SidebarMenuItem>
                          <SidebarMenuButton
                            asChild
                            tooltip="Daha fazla göster"
                            className="text-muted-foreground"
                          >
                            <Link href="/sohbetler" onClick={handleNavClick}>
                              <RiMoreLine />
                              <span>Daha fazla göster</span>
                            </Link>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      </motion.div>
                    ) : null}
                  </SidebarMenu>
                </SidebarGroupContent>
              </div>
              {/* Kenar fade overlay'leri: metni maskelemeden (mask/opacity yazıyı
                  GPU katmanına alıp scroll sırasında "bold" gösteriyordu) sidebar
                  arka planından şeffafa geçen ince gradient şeritler. Yalnızca o
                  yönde kaydırılacak içerik varken görünür. */}
              <div
                aria-hidden
                className={cn(
                  "pointer-events-none absolute inset-x-0 top-0 h-4 bg-gradient-to-b from-sidebar to-transparent transition-opacity duration-200",
                  fade.top ? "opacity-100" : "opacity-0"
                )}
              />
              <div
                aria-hidden
                className={cn(
                  "pointer-events-none absolute inset-x-0 bottom-0 h-4 bg-gradient-to-t from-sidebar to-transparent transition-opacity duration-200",
                  fade.bottom ? "opacity-100" : "opacity-0"
                )}
              />
            </div>
          )}
        </AnimatePresence>
      </SidebarGroup>

      <RailHistoryLink onNavigate={handleNavClick} />

      <ConversationRenameDialog
        target={renameTarget}
        onClose={() => setRenameTarget(null)}
      />
      <ConversationDeleteDialog
        target={deleteTarget}
        activeId={activeId}
        onClose={() => setDeleteTarget(null)}
      />
      {shareTarget ? (
        <ShareConversationDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          conversationId={shareTarget.id}
          title={shareTarget.title}
        />
      ) : null}
    </>
  )
}
