import "server-only"
import { and, desc, eq, sql } from "drizzle-orm"
import { z } from "zod"

import { db, conversationShares, recordShares } from "@/lib/db"
import {
  buildShareSnapshot,
  generateShareToken,
  shareAuthorNameFor,
} from "@/lib/data/conversation-shares"
import { buildRecordSnapshot, recordShareStatus } from "@/lib/data/record-shares"
import type { RecordShareKind } from "@/lib/records/record-data"
import type { ShareKind } from "@/lib/share/paths"
import type { ShareInfo, ShareResult as Result, ShareStatus } from "@/lib/share/types"
import { shareLimited as limited } from "@/lib/security/rate-limit"
import { isUuid } from "@/lib/utils"
import { logError } from "@/lib/ai/telemetry"
import type { ServiceCtx } from "./context"

// Her sorgu userId ile kapsanır; sahiplik hatası "not_found" döner (varlık sızmasın).
// Kaldırma uçlarında hız limiti yok: erişimi geri almak her zaman mümkün olmalı.

// ─── Sohbet paylaşımı ───

const conversationIdSchema = z.string().refine(isUuid)

function ownedConversationShare(conversationId: string, userId: string) {
  return and(
    eq(conversationShares.conversationId, conversationId),
    eq(conversationShares.userId, userId),
  )
}

export async function getConversationShareStatus(
  ctx: ServiceCtx,
  conversationId: string,
): Promise<Result<{ status: ShareStatus }>> {
  if (!isUuid(conversationId)) return { ok: false, error: "not_found" }
  const [[share], authorName] = await Promise.all([
    db
      .select({
        token: conversationShares.token,
        anonymous: conversationShares.anonymous,
        hideImages: conversationShares.hideImages,
      })
      .from(conversationShares)
      .where(ownedConversationShare(conversationId, ctx.userId))
      .limit(1),
    shareAuthorNameFor(ctx.userId),
  ])
  return { ok: true, status: { authorName, share: share ?? null } }
}

/** Paylaşır ya da var olan kopyayı günceller; token değişmez, içerik aynıysa tarih ilerlemez. */
export async function shareConversation(
  ctx: ServiceCtx,
  input: { conversationId: string; anonymous: boolean; hideImages?: boolean },
): Promise<Result<{ share: ShareInfo; created: boolean }>> {
  const parsed = z
    .object({
      conversationId: conversationIdSchema,
      anonymous: z.boolean(),
      hideImages: z.boolean().default(true),
    })
    .safeParse(input)
  if (!parsed.success) return { ok: false, error: "not_found" }
  const { conversationId, anonymous, hideImages } = parsed.data
  const userId = ctx.userId
  if (await limited(userId)) return { ok: false, error: "rate_limited" }

  const built = await buildShareSnapshot(conversationId, userId)
  if (!built.ok) return { ok: false, error: built.error }
  const { title, messages, contentHash, images } = built.snapshot
  // Görselsiz kopyada gizli saklanır: sonradan eklenen görsel habersiz açılmasın.
  const storedHideImages = images.length > 0 ? hideImages : true

  try {
    const now = new Date()
    const [row] = await db
      .insert(conversationShares)
      .values({
        token: generateShareToken(),
        conversationId,
        userId,
        title,
        messages,
        contentHash,
        anonymous,
        images,
        hideImages: storedHideImages,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: conversationShares.conversationId,
        set: {
          title,
          messages,
          contentHash,
          anonymous,
          images,
          hideImages: storedHideImages,
          updatedAt: sql`CASE WHEN ${conversationShares.contentHash} = excluded."contentHash" THEN ${conversationShares.updatedAt} ELSE excluded."updatedAt" END`,
        },
        setWhere: eq(conversationShares.userId, userId),
      })
      .returning({
        token: conversationShares.token,
        anonymous: conversationShares.anonymous,
        hideImages: conversationShares.hideImages,
        // INSERT edilen satırda xmax = 0.
        created: sql<boolean>`(xmax = 0)`,
      })
    if (!row) return { ok: false, error: "not_found" }
    const { created, ...share } = row
    return { ok: true, created, share }
  } catch (err) {
    logError("[shareConversation] failed", err)
    return { ok: false, error: "failed" }
  }
}

export async function setConversationShareFlags(
  ctx: ServiceCtx,
  input: { conversationId: string; anonymous?: boolean; hideImages?: boolean },
): Promise<Result<{ anonymous: boolean; hideImages: boolean }>> {
  const parsed = z
    .object({
      conversationId: conversationIdSchema,
      anonymous: z.boolean().optional(),
      hideImages: z.boolean().optional(),
    })
    .safeParse(input)
  if (!parsed.success) return { ok: false, error: "not_found" }
  const { conversationId, anonymous, hideImages } = parsed.data
  if (anonymous === undefined && hideImages === undefined) {
    return { ok: false, error: "not_found" }
  }
  if (await limited(ctx.userId)) return { ok: false, error: "rate_limited" }

  const rows = await db
    .update(conversationShares)
    .set({ anonymous, hideImages })
    .where(ownedConversationShare(conversationId, ctx.userId))
    .returning({
      anonymous: conversationShares.anonymous,
      hideImages: conversationShares.hideImages,
    })
  if (rows.length === 0) return { ok: false, error: "not_found" }
  return { ok: true, ...rows[0] }
}

export async function unshareConversation(
  ctx: ServiceCtx,
  conversationId: string,
): Promise<Result<object>> {
  if (!isUuid(conversationId)) return { ok: false, error: "not_found" }
  await db
    .delete(conversationShares)
    .where(ownedConversationShare(conversationId, ctx.userId))
  return { ok: true }
}

// ─── Sepet / fiş paylaşımı ───

export type RecordShareTarget = { kind: RecordShareKind; recordId: string }

const targetSchema = z.object({
  kind: z.enum(["basket", "receipt"]),
  recordId: z.string().refine(isUuid),
})

function targetColumn(kind: RecordShareKind) {
  return kind === "basket" ? recordShares.basketId : recordShares.receiptId
}

function ownedRecordShare(kind: RecordShareKind, recordId: string, userId: string) {
  return and(
    eq(targetColumn(kind), recordId),
    eq(recordShares.kind, kind),
    eq(recordShares.userId, userId),
  )
}

export async function getRecordShareStatus(
  ctx: ServiceCtx,
  input: RecordShareTarget,
): Promise<Result<{ status: ShareStatus }>> {
  const parsed = targetSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: "not_found" }
  const { kind, recordId } = parsed.data
  return { ok: true, status: await recordShareStatus(kind, recordId, ctx.userId) }
}

export async function shareRecord(
  ctx: ServiceCtx,
  input: RecordShareTarget & { anonymous: boolean; hideImages?: boolean },
): Promise<Result<{ share: ShareInfo; created: boolean }>> {
  const parsed = targetSchema
    .extend({ anonymous: z.boolean(), hideImages: z.boolean().default(true) })
    .safeParse(input)
  if (!parsed.success) return { ok: false, error: "not_found" }
  const { kind, recordId, anonymous, hideImages } = parsed.data
  const userId = ctx.userId
  if (await limited(userId)) return { ok: false, error: "rate_limited" }

  const built = await buildRecordSnapshot(kind, recordId, userId)
  if (!built.ok) return { ok: false, error: built.error }
  const { title, data, contentHash, imageKey } = built.snapshot
  const storedHideImages = imageKey ? hideImages : true

  try {
    const now = new Date()
    const [row] = await db
      .insert(recordShares)
      .values({
        token: generateShareToken(),
        kind,
        basketId: kind === "basket" ? recordId : null,
        receiptId: kind === "receipt" ? recordId : null,
        userId,
        title,
        snapshot: data,
        contentHash,
        anonymous,
        imageKey,
        hideImages: storedHideImages,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: targetColumn(kind),
        set: {
          title,
          snapshot: data,
          contentHash,
          anonymous,
          imageKey,
          hideImages: storedHideImages,
          updatedAt: sql`CASE WHEN ${recordShares.contentHash} = excluded."contentHash" THEN ${recordShares.updatedAt} ELSE excluded."updatedAt" END`,
        },
        setWhere: eq(recordShares.userId, userId),
      })
      .returning({
        token: recordShares.token,
        anonymous: recordShares.anonymous,
        hideImages: recordShares.hideImages,
        created: sql<boolean>`(xmax = 0)`,
      })
    if (!row) return { ok: false, error: "not_found" }
    const { created, ...share } = row
    return { ok: true, created, share }
  } catch (err) {
    logError("[shareRecord] failed", err)
    return { ok: false, error: "failed" }
  }
}

export async function setRecordShareFlags(
  ctx: ServiceCtx,
  input: RecordShareTarget & { anonymous?: boolean; hideImages?: boolean },
): Promise<Result<{ anonymous: boolean; hideImages: boolean }>> {
  const parsed = targetSchema
    .extend({ anonymous: z.boolean().optional(), hideImages: z.boolean().optional() })
    .safeParse(input)
  if (!parsed.success) return { ok: false, error: "not_found" }
  const { kind, recordId, anonymous, hideImages } = parsed.data
  if (anonymous === undefined && hideImages === undefined) {
    return { ok: false, error: "not_found" }
  }
  if (await limited(ctx.userId)) return { ok: false, error: "rate_limited" }

  const rows = await db
    .update(recordShares)
    .set({ anonymous, hideImages })
    .where(ownedRecordShare(kind, recordId, ctx.userId))
    .returning({
      anonymous: recordShares.anonymous,
      hideImages: recordShares.hideImages,
    })
  if (rows.length === 0) return { ok: false, error: "not_found" }
  return { ok: true, ...rows[0] }
}

export async function unshareRecord(
  ctx: ServiceCtx,
  input: RecordShareTarget,
): Promise<Result<object>> {
  const parsed = targetSchema.safeParse(input)
  if (!parsed.success) return { ok: false, error: "not_found" }
  const { kind, recordId } = parsed.data
  await db.delete(recordShares).where(ownedRecordShare(kind, recordId, ctx.userId))
  return { ok: true }
}

// ─── Tüm paylaşımlar (Ayarlar → Paylaşılan bağlantılar) ───

const SOURCE_LIMIT = 500

export type SharedLinkSource = "conversations" | "records"

export type SharedLink = {
  kind: ShareKind
  id: string
  title: string
  token: string
  anonymous: boolean
  hideImages: boolean
  sharedAt: string
}

export type SharedLinkList = {
  links: SharedLink[]
  authorName: string | null
  /** Okunamayan kaynaklar; yalnız onlar için hata gösterilir. */
  failed: SharedLinkSource[]
  /** Bir kaynak tavanı aştı: en yeni bağlantılar listelendi. */
  truncated: boolean
}

export const sharedLinkScopeSchema = z.enum(["all", "conversation", "basket", "receipt"])
export type SharedLinkScope = z.infer<typeof sharedLinkScopeSchema>

async function conversationLinks(userId: string) {
  const rows = await db
    .select({
      id: conversationShares.conversationId,
      title: conversationShares.title,
      token: conversationShares.token,
      anonymous: conversationShares.anonymous,
      hideImages: conversationShares.hideImages,
      updatedAt: conversationShares.updatedAt,
    })
    .from(conversationShares)
    .where(eq(conversationShares.userId, userId))
    .orderBy(desc(conversationShares.updatedAt))
    .limit(SOURCE_LIMIT + 1)
  return {
    truncated: rows.length > SOURCE_LIMIT,
    links: rows.slice(0, SOURCE_LIMIT).map(
      (r): SharedLink => ({
        kind: "conversation",
        id: r.id,
        title: r.title,
        token: r.token,
        anonymous: r.anonymous,
        hideImages: r.hideImages,
        sharedAt: r.updatedAt.toISOString(),
      }),
    ),
  }
}

async function recordLinks(userId: string) {
  const rows = await db
    .select({
      kind: recordShares.kind,
      basketId: recordShares.basketId,
      receiptId: recordShares.receiptId,
      title: recordShares.title,
      token: recordShares.token,
      anonymous: recordShares.anonymous,
      hideImages: recordShares.hideImages,
      updatedAt: recordShares.updatedAt,
    })
    .from(recordShares)
    .where(eq(recordShares.userId, userId))
    .orderBy(desc(recordShares.updatedAt))
    .limit(SOURCE_LIMIT + 1)
  return {
    truncated: rows.length > SOURCE_LIMIT,
    links: rows.slice(0, SOURCE_LIMIT).flatMap((r): SharedLink[] => {
      const id = r.kind === "basket" ? r.basketId : r.receiptId
      return id
        ? [
            {
              kind: r.kind,
              id,
              title: r.title,
              token: r.token,
              anonymous: r.anonymous,
              hideImages: r.hideImages,
              sharedAt: r.updatedAt.toISOString(),
            },
          ]
        : []
    }),
  }
}

export async function listSharedLinks(ctx: ServiceCtx): Promise<SharedLinkList> {
  const sources: SharedLinkSource[] = ["conversations", "records"]
  const [authorName, results] = await Promise.all([
    shareAuthorNameFor(ctx.userId).catch(() => null),
    Promise.allSettled([conversationLinks(ctx.userId), recordLinks(ctx.userId)]),
  ])
  const list: SharedLinkList = { links: [], authorName, failed: [], truncated: false }
  results.forEach((res, i) => {
    if (res.status === "fulfilled") {
      list.links.push(...res.value.links)
      list.truncated ||= res.value.truncated
    } else {
      logError(`[listSharedLinks] ${sources[i]} failed`, res.reason)
      list.failed.push(sources[i])
    }
  })
  list.links.sort((a, b) => b.sharedAt.localeCompare(a.sharedAt))
  return list
}

export async function unshareSharedLinks(
  ctx: ServiceCtx,
  scope: SharedLinkScope,
): Promise<Result<{ deleted: number }>> {
  const parsed = sharedLinkScopeSchema.safeParse(scope)
  if (!parsed.success) return { ok: false, error: "not_found" }
  const target = parsed.data
  const userId = ctx.userId

  const tasks: Promise<number>[] = []
  if (target === "all" || target === "conversation") {
    tasks.push(
      db
        .delete(conversationShares)
        .where(eq(conversationShares.userId, userId))
        .returning({ id: conversationShares.id })
        .then((rows) => rows.length),
    )
  }
  if (target !== "conversation") {
    tasks.push(
      db
        .delete(recordShares)
        .where(
          target === "all"
            ? eq(recordShares.userId, userId)
            : and(eq(recordShares.userId, userId), eq(recordShares.kind, target)),
        )
        .returning({ id: recordShares.id })
        .then((rows) => rows.length),
    )
  }

  const results = await Promise.allSettled(tasks)
  let deleted = 0
  let failed = false
  for (const res of results) {
    if (res.status === "fulfilled") deleted += res.value
    else {
      failed = true
      logError("[unshareSharedLinks] failed", res.reason)
    }
  }
  return failed ? { ok: false, error: "failed" } : { ok: true, deleted }
}
