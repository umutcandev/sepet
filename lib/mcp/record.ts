import "server-only"
import { nanoid } from "nanoid"

import { redis } from "@/lib/redis"
import { withUserLock } from "@/lib/security/user-lock"
import type {
  MatchResult,
  OptimizationSummary,
  ParsedItem,
  ReceiptComparison,
} from "@/lib/ai/schemas"
import {
  appendMessages,
  ownedConversationId,
  setConversationStatus,
} from "@/lib/data/conversations"
import { createConversation } from "@/lib/services/conversations"
import type { ListItem, ReceiptLine } from "@/lib/services/pricing"
import type { ServiceCtx } from "@/lib/services/context"
import { McpToolError } from "./errors"
import { encodeRecordId } from "./ids"
import { webUrl } from "./helpers"

// MCP'den yapılan fiyatlamalar web'dekiyle AYNI tool part'larıyla saklanır:
// sohbet web'de harita, ürün seçici ve paylaşımla açılır. İstemcideki sohbetin
// kendisi değil, yalnız araca gelen girdi ve Sepet'in çıktısı kaydedilir.

const GROUP_WINDOW_S = 30 * 60

// İstemci adı başlığa girmez; liste rozeti/simgesi zaten gösteriyor.
function titleFor(names: string[]): string {
  const head = names.slice(0, 2).map((n) => n.trim()).filter(Boolean).join(", ")
  const more = names.length > 2 ? ` +${names.length - 2}` : ""
  return `${head || "Liste"}${more}`.slice(0, 100)
}

/** Aynı bağlantıdan 30 dk içindeki fiyatlamalar tek sohbette toplanır. */
async function targetConversation(
  ctx: ServiceCtx,
  grantId: string,
  explicitId: string | undefined,
  names: string[],
): Promise<{ id: string; created: boolean }> {
  if (explicitId) {
    const owned = await ownedConversationId(explicitId, ctx.userId)
    if (!owned) throw new McpToolError("bulunamadi", "Bu sohbet bulunamadı.")
    return { id: owned, created: false }
  }
  const key = `mcp:conv:${grantId}`
  const recent = await redis.get<string>(key).catch(() => null)
  const owned = recent ? await ownedConversationId(recent, ctx.userId) : null
  if (owned) {
    await redis.expire(key, GROUP_WINDOW_S).catch(() => {})
    return { id: owned, created: false }
  }
  const conv = await createConversation(ctx, {
    title: titleFor(names),
  })
  await redis.set(key, conv.id, { ex: GROUP_WINDOW_S }).catch(() => {})
  return { id: conv.id, created: true }
}

// Ek uyumu gerektiren kalıp ("X'den") yerine istemci adı parantezde.
function userLine(clientName: string, lead: string, lines: string[]): string {
  return `${lead} (${clientName} üzerinden): ${lines.join(", ")}`.slice(0, 4000)
}

const fmtQty = (q: number, unit: string) => `${Number(q.toFixed(3))} ${unit}`

function done(id: string, input: unknown, output: unknown, type: string) {
  return { type, toolCallId: id, state: "output-available", input, output }
}

export type RecordedPricing = { conversationId: string; recordId: string; url: string }

export async function recordPricing(
  ctx: ServiceCtx,
  grantId: string,
  opts: {
    conversationId?: string
    items: ListItem[]
    parsedItems: ParsedItem[]
    matches: MatchResult[]
    summary: OptimizationSummary
    text: string
  },
): Promise<RecordedPricing> {
  return withUserLock(ctx.userId, "mcp-record", () => writePricing(ctx, grantId, opts))
}

async function writePricing(
  ctx: ServiceCtx,
  grantId: string,
  opts: Parameters<typeof recordPricing>[2],
): Promise<RecordedPricing> {
  const client = ctx.clientName ?? "MCP"
  const conv = await targetConversation(
    ctx,
    grantId,
    opts.conversationId,
    opts.items.map((i) => i.rawName),
  )
  const contextId = nanoid()
  await appendMessages(conv.id, ctx.userId, [
    {
      role: "user",
      parts: [
        {
          type: "text",
          text: userLine(
            client,
            "Liste",
            opts.items.map((i) => `${i.rawName} ${fmtQty(i.quantity, i.unit)}`),
          ),
        },
      ],
      metadata: { source: "mcp", client },
    },
    {
      role: "assistant",
      parts: [
        done(nanoid(), { items: opts.parsedItems }, { matches: opts.matches }, "tool-lookupProducts"),
        done(nanoid(), { matches: opts.matches }, opts.summary, "tool-summarizeOptimization"),
        done(
          contextId,
          {},
          { items: opts.items, matches: opts.matches, summary: opts.summary },
          "tool-basketContext",
        ),
        { type: "text", text: opts.text },
      ],
    },
  ])
  await setConversationStatus(conv.id, ctx.userId, "completed")
  return {
    conversationId: conv.id,
    recordId: encodeRecordId("f", conv.id, contextId),
    url: webUrl(`/asistan/${conv.id}`),
  }
}

export async function recordReceipt(
  ctx: ServiceCtx,
  grantId: string,
  opts: {
    receipt: {
      marketName: string | null
      purchaseDate: string | null
      totalAmount: number | null
      items: ReceiptLine[]
    }
    parsedItems: ParsedItem[]
    matches: MatchResult[]
    summary: OptimizationSummary
    comparison: ReceiptComparison
    text: string
  },
): Promise<RecordedPricing> {
  return withUserLock(ctx.userId, "mcp-record", () => writeReceipt(ctx, grantId, opts))
}

async function writeReceipt(
  ctx: ServiceCtx,
  grantId: string,
  opts: Parameters<typeof recordReceipt>[2],
): Promise<RecordedPricing> {
  const client = ctx.clientName ?? "MCP"
  const r = opts.receipt
  const conv = await targetConversation(
    ctx,
    grantId,
    undefined,
    [r.marketName ? `${r.marketName} fişi` : "Fiş"],
  )
  const compareId = nanoid()
  await appendMessages(conv.id, ctx.userId, [
    {
      role: "user",
      parts: [
        {
          type: "text",
          text: userLine(
            client,
            `${r.marketName ?? "Market"} fişi`,
            r.items.map((i) => `${i.rawName} ${fmtQty(i.quantity, i.unit)}`),
          ),
        },
      ],
      metadata: { source: "mcp", client },
    },
    {
      role: "assistant",
      parts: [
        done(nanoid(), { items: opts.parsedItems }, { matches: opts.matches }, "tool-lookupProducts"),
        done(nanoid(), { matches: opts.matches }, opts.summary, "tool-summarizeOptimization"),
        done(
          compareId,
          {},
          {
            comparison: opts.comparison,
            receiptContext: {
              imageUrl: null,
              imageR2Key: null,
              marketName: r.marketName,
              purchaseDate: r.purchaseDate,
              totalAmount: r.totalAmount,
              items: r.items,
            },
            summary: opts.summary,
            matches: opts.matches,
          },
          "tool-receiptComparison",
        ),
        { type: "text", text: opts.text },
      ],
    },
  ])
  await setConversationStatus(conv.id, ctx.userId, "completed")
  return {
    conversationId: conv.id,
    recordId: encodeRecordId("k", conv.id, compareId),
    url: webUrl(`/asistan/${conv.id}`),
  }
}
