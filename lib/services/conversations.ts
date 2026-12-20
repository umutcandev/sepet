import "server-only"
import { and, asc, desc, eq, exists, ilike, inArray, isNull, or, sql } from "drizzle-orm"
import type { UIMessage } from "ai"
import { db, conversations, conversationMessages } from "@/lib/db"
import {
  type ConversationSort,
  DEFAULT_CONVERSATION_SORT,
} from "@/lib/conversation-sort"
import { escapeLike, isUuid } from "@/lib/utils"
import { getSavedBasketsForConversation } from "@/lib/data/baskets"
import { getSavedReceiptsForConversation } from "@/lib/data/receipts"
import type { SearchRange, ServiceCtx } from "./context"

const TITLE_MAX = 100
const SEED_TITLE_MAX = 60
const PAGE_SIZE = 30
const SEARCH_LIMIT = 200
const BULK_DELETE_CHUNK = 100

export type StoredMessage = Pick<UIMessage, "id" | "role" | "parts"> & {
  metadata?: unknown
  /** Kaydedildiği an (ISO). */
  createdAt: string
}

const listColumns = {
  id: conversations.id,
  title: conversations.title,
  updatedAt: conversations.updatedAt,
  status: conversations.status,
  starred: conversations.starred,
  source: conversations.source,
  clientName: conversations.clientName,
} as const

export function titleFromMessage(msg: UIMessage): string {
  const parts = msg.parts ?? []
  for (const p of parts) {
    if (p.type === "text") {
      const text = (p as { text?: unknown }).text
      if (typeof text === "string" && text.trim()) {
        const trimmed = text.trim().replace(/\s+/g, " ")
        return trimmed.length > SEED_TITLE_MAX
          ? trimmed.slice(0, SEED_TITLE_MAX).trimEnd() + "…"
          : trimmed
      }
    }
  }
  for (const p of parts) {
    const mediaType = (p as { mediaType?: unknown }).mediaType
    if (p.type === "file" && typeof mediaType === "string" && mediaType.startsWith("image/")) {
      return "Fiş analizi"
    }
  }
  return "Yeni sohbet"
}

export async function createConversation(
  ctx: ServiceCtx,
  input: { title: string },
): Promise<{ id: string; title: string }> {
  const title = input.title.trim().slice(0, TITLE_MAX) || "Yeni sohbet"
  const [row] = await db
    .insert(conversations)
    .values({
      userId: ctx.userId,
      title,
      source: ctx.source,
      clientName: ctx.source === "mcp" ? (ctx.clientName ?? null) : null,
    })
    .returning({ id: conversations.id, title: conversations.title })
  if (!row) throw new Error("conversation_insert_failed")
  return row
}

// Eşit updatedAt/başlıkta offset sayfalaması kaymasın diye id ile stabilize edilir.
function orderByForSort(sort: ConversationSort) {
  const lowerTitle = sql`lower(${conversations.title})`
  switch (sort) {
    case "date_asc":
      return [asc(conversations.updatedAt), asc(conversations.id)]
    case "name_asc":
      return [asc(lowerTitle), asc(conversations.id)]
    case "name_desc":
      return [desc(lowerTitle), asc(conversations.id)]
    case "date_desc":
    default:
      return [desc(conversations.updatedAt), asc(conversations.id)]
  }
}

export async function listConversations(ctx: ServiceCtx) {
  return db
    .select(listColumns)
    .from(conversations)
    .where(eq(conversations.userId, ctx.userId))
    .orderBy(desc(conversations.updatedAt))
    .limit(100)
}

export type ConversationFilter = { starred?: boolean; source?: "web" | "mcp" }

function ownedWhere(ctx: ServiceCtx, filter: ConversationFilter = {}) {
  return and(
    eq(conversations.userId, ctx.userId),
    filter.starred === undefined ? undefined : eq(conversations.starred, filter.starred),
    filter.source ? eq(conversations.source, filter.source) : undefined,
  )
}

export async function listConversationsPaginated(
  ctx: ServiceCtx,
  opts: {
    offset?: number
    sort?: ConversationSort
    pageSize?: number
    filter?: ConversationFilter
  } = {},
) {
  const pageSize = opts.pageSize ?? PAGE_SIZE
  const items = await db
    .select(listColumns)
    .from(conversations)
    .where(ownedWhere(ctx, opts.filter))
    .orderBy(...orderByForSort(opts.sort ?? DEFAULT_CONVERSATION_SORT))
    .limit(pageSize + 1)
    .offset(opts.offset ?? 0)
  const hasMore = items.length > pageSize
  if (hasMore) items.pop()
  return { items, hasMore }
}

/** Başlıkta ya da mesaj içeriğinde (jsonb parts) geçen sohbetler. */
export async function searchConversations(
  ctx: ServiceCtx,
  query: string,
  sort: ConversationSort = DEFAULT_CONVERSATION_SORT,
  filter: ConversationFilter = {},
  range: SearchRange = { offset: 0, limit: SEARCH_LIMIT },
) {
  const q = query.trim()
  if (!q || q.length > 100) return []
  const pattern = `%${escapeLike(q)}%`

  const messageMatch = exists(
    db
      .select({ one: sql`1` })
      .from(conversationMessages)
      .where(
        and(
          eq(conversationMessages.conversationId, conversations.id),
          sql`${conversationMessages.parts}::text ILIKE ${pattern}`,
        ),
      ),
  )

  return db
    .select(listColumns)
    .from(conversations)
    .where(
      and(ownedWhere(ctx, filter), or(ilike(conversations.title, pattern), messageMatch)),
    )
    .orderBy(...orderByForSort(sort))
    .offset(range.offset)
    .limit(range.limit)
}

export async function getConversation(
  ctx: ServiceCtx,
  id: string,
): Promise<{
  id: string
  title: string
  messages: StoredMessage[]
  savedBaskets: Record<string, string>
  savedReceipts: Record<string, string>
} | null> {
  if (!isUuid(id)) return null

  const [conv] = await db
    .select({ id: conversations.id, title: conversations.title })
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, ctx.userId)))
    .limit(1)
  if (!conv) return null

  const [rows, savedBaskets, savedReceipts] = await Promise.all([
    db
      .select({
        id: conversationMessages.id,
        role: conversationMessages.role,
        parts: conversationMessages.parts,
        metadata: conversationMessages.metadata,
        createdAt: conversationMessages.createdAt,
      })
      .from(conversationMessages)
      .where(eq(conversationMessages.conversationId, id))
      .orderBy(asc(conversationMessages.sequence)),
    getSavedBasketsForConversation(id, ctx.userId),
    getSavedReceiptsForConversation(id, ctx.userId),
  ])

  const messages: StoredMessage[] = rows.map((r) => ({
    id: r.id,
    role: r.role as UIMessage["role"],
    parts: (r.parts ?? []) as UIMessage["parts"],
    metadata: r.metadata ?? undefined,
    createdAt: r.createdAt.toISOString(),
  }))

  return { id: conv.id, title: conv.title, messages, savedBaskets, savedReceipts }
}

export type ConversationMeta = {
  id: string
  title: string
  status: string
  starred: boolean
  source: "web" | "mcp"
  clientName: string | null
  updatedAt: Date
  /** Sürmekte olan turun akışı; yoksa null. */
  activeStreamId: string | null
}

export async function getConversationMeta(
  ctx: ServiceCtx,
  id: string,
): Promise<ConversationMeta | null> {
  if (!isUuid(id)) return null
  const [row] = await db
    .select({
      ...listColumns,
      activeStreamId: conversations.activeStreamId,
      activeStreamAt: conversations.activeStreamAt,
    })
    .from(conversations)
    .where(and(eq(conversations.id, id), eq(conversations.userId, ctx.userId)))
    .limit(1)
  if (!row) return null
  const { activeStreamAt, ...meta } = row
  const live = activeStreamAt && Date.now() - activeStreamAt.getTime() < DEAD_TURN_S * 1000
  return live ? meta : { ...meta, activeStreamId: null }
}

// Chat route'un maxDuration'ını (120 sn) aşmış bir tur, finally'si çalışmamış (öldürülmüş) bir turdur.
const DEAD_TURN_S = 150

/**
 * Tur slotunu atomik alır: oku-sonra-yaz arasında ikinci bir tur araya giremez.
 * Sürmekte olan (taze) bir tur varsa false.
 */
export async function claimActiveStream(
  ctx: ServiceCtx,
  id: string,
  streamId: string,
): Promise<boolean> {
  const rows = await db
    .update(conversations)
    .set({ activeStreamId: streamId, activeStreamAt: sql`now()` })
    .where(
      and(
        eq(conversations.id, id),
        eq(conversations.userId, ctx.userId),
        or(
          isNull(conversations.activeStreamId),
          isNull(conversations.activeStreamAt),
          sql`${conversations.activeStreamAt} < now() - make_interval(secs => ${DEAD_TURN_S})`,
        ),
      ),
    )
    .returning({ id: conversations.id })
  return rows.length > 0
}

/** Yalnız hâlâ bu akışı gösteriyorsa temizler; arada başlamış yeni turu silmez. */
export async function clearActiveStream(
  ctx: ServiceCtx,
  id: string,
  streamId: string,
): Promise<void> {
  await db
    .update(conversations)
    .set({ activeStreamId: null, activeStreamAt: null })
    .where(
      and(
        eq(conversations.id, id),
        eq(conversations.userId, ctx.userId),
        eq(conversations.activeStreamId, streamId),
      ),
    )
}

/** Yalnız bu kullanıcının sohbetleri silinir; gerçekte silinen id'ler döner. */
export async function deleteConversations(
  ctx: ServiceCtx,
  ids: string[],
): Promise<{ deleted: number; ids: string[] }> {
  const valid = Array.from(new Set(ids)).filter((id) => isUuid(id))
  const deletedIds: string[] = []
  for (let i = 0; i < valid.length; i += BULK_DELETE_CHUNK) {
    const rows = await db
      .delete(conversations)
      .where(
        and(
          inArray(conversations.id, valid.slice(i, i + BULK_DELETE_CHUNK)),
          eq(conversations.userId, ctx.userId),
        ),
      )
      .returning({ id: conversations.id })
    deletedIds.push(...rows.map((r) => r.id))
  }
  return { deleted: deletedIds.length, ids: deletedIds }
}

/** updatedAt'e dokunmaz: yıldızlamak sohbeti listede zıplatmaz. */
export async function setConversationStarred(
  ctx: ServiceCtx,
  id: string,
  starred: boolean,
): Promise<boolean> {
  if (!isUuid(id)) return false
  const rows = await db
    .update(conversations)
    .set({ starred })
    .where(and(eq(conversations.id, id), eq(conversations.userId, ctx.userId)))
    .returning({ id: conversations.id })
  return rows.length > 0
}

export async function renameConversation(
  ctx: ServiceCtx,
  id: string,
  title: string,
): Promise<boolean> {
  const trimmed = title.trim().slice(0, TITLE_MAX)
  if (!trimmed) throw new Error("empty_title")
  if (!isUuid(id)) return false
  const rows = await db
    .update(conversations)
    .set({ title: trimmed, updatedAt: new Date() })
    .where(and(eq(conversations.id, id), eq(conversations.userId, ctx.userId)))
    .returning({ id: conversations.id })
  return rows.length > 0
}
