// Route'la aynı chunk üreticileri ve AI SDK'nın SSE kodlayıcısı kullanılır; veriler
// lib/assistant/share-snapshot.fixture.json'dan. Gerçek kayıt için bkz. chat-stream.md.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { createUIMessageStream, createUIMessageStreamResponse, type UIMessageChunk } from "ai"

import {
  dataPart,
  reasoningDelta,
  reasoningEnd,
  reasoningStart,
  textDelta,
  textEnd,
  textStart,
  toolInputAvailable,
  toolOutputAvailable,
} from "../lib/assistant/ui-chunks"

type Part = { type: string; output?: unknown; text?: string }
type Msg = { role: string; parts: Part[]; metadata?: unknown }

const root = process.cwd()
const dir = join(root, "docs", "android", "api", "fixtures")
mkdirSync(dir, { recursive: true })

const stored = JSON.parse(
  readFileSync(join(root, "lib", "assistant", "share-snapshot.fixture.json"), "utf8"),
) as Msg[]
const output = (type: string) =>
  stored.flatMap((m) => m.parts).find((p) => p.type === `tool-${type}`)?.output

const CONV = "0b6f1a52-6a77-4c9e-9a51-2f7a4f0c1d2e"
let seq = 0
const id = () => `fx${String(++seq).padStart(4, "0")}`

function text(s: string): UIMessageChunk[] {
  const t = id()
  return [textStart(t), textDelta(t, s), textEnd(t)]
}

async function write(name: string, chunks: UIMessageChunk[]) {
  const stream = createUIMessageStream({
    generateId: () => `msg-${name}`,
    execute: ({ writer }) => {
      for (const c of chunks) writer.write(c)
    },
  })
  const body = await createUIMessageStreamResponse({ stream }).text()
  writeFileSync(join(dir, `${name}.sse`), body)
}

const draft = output("parseShoppingList")
const lookup = output("lookupProducts") as { matches: unknown[] }
const summary = output("summarizeOptimization")
const basketContext = output("basketContext")
const IMAGE_KEY = "receipts/u1/a.jpg"
const IMAGE_URL = `https://receipts.example.com/${IMAGE_KEY}`
// Paylaşım kaydında görsel alanları boş; gerçek tur yüklenen görselin adresini döndürür.
const analysis = {
  ...(output("analyzeImage") as Record<string, unknown>),
  receiptImageUrl: IMAGE_URL,
  receiptImageR2Key: IMAGE_KEY,
}
const comparison = output("receiptComparison")

async function main() {
  const parse = id()
  await write("text-list", [
    { type: "start" },
    dataPart("conversation-id", { id: CONV, title: "süt al" }),
    toolInputAvailable(parse, "parseShoppingList", { rawText: "süt al" }),
    ...((): UIMessageChunk[] => {
      const r = id()
      return [reasoningStart(r), reasoningDelta(r, "Tek kalem: 1 litre süt."), reasoningEnd(r)]
    })(),
    toolOutputAvailable(parse, draft),
    ...text("Listeni hazırladım."),
    dataPart("conversation-title", { id: CONV, title: "Süt alışverişi" }),
    dataPart("conversation-status", { id: CONV, status: "awaiting" }),
    { type: "finish" },
  ])

  const lookupId = id()
  const sumId = id()
  const ctxId = id()
  await write("basket-approval", [
    { type: "start" },
    toolInputAvailable(lookupId, "lookupProducts", { items: [{ name: "süt", quantity: 1, unit: "l", searchQuery: "süt" }] }),
    dataPart("lookup-progress", { id: lookupId, phase: "search", done: 1, total: 1 }),
    dataPart("lookup-progress", { id: lookupId, phase: "match", done: 1, total: 1 }),
    toolOutputAvailable(lookupId, lookup),
    toolInputAvailable(sumId, "summarizeOptimization", { matches: lookup.matches }),
    toolOutputAvailable(sumId, summary),
    toolInputAvailable(ctxId, "basketContext", {}),
    toolOutputAvailable(ctxId, basketContext),
    ...text("En ucuz tek market Migros."),
    dataPart("conversation-status", { id: CONV, status: "completed" }),
    { type: "finish" },
  ])

  const img = id()
  await write("receipt-image", [
    { type: "start" },
    toolInputAvailable(img, "analyzeImage", { imageUrl: IMAGE_URL }),
    toolOutputAvailable(img, analysis),
    ...text("Fişindeki kalemleri çıkardım. Bir göz atıp gerekirse düzeltebilirsin."),
    dataPart("conversation-status", { id: CONV, status: "awaiting" }),
    { type: "finish" },
  ])

  const rl = id()
  const rs = id()
  const rc = id()
  await write("receipt-approval", [
    { type: "start" },
    toolInputAvailable(rl, "lookupProducts", { items: [] }),
    toolOutputAvailable(rl, lookup),
    toolInputAvailable(rs, "summarizeOptimization", { matches: lookup.matches }),
    toolOutputAvailable(rs, summary),
    toolInputAvailable(rc, "receiptComparison", {}),
    toolOutputAvailable(rc, comparison),
    ...text("Aynı ürünler bugün Migros'ta en ucuz."),
    dataPart("conversation-status", { id: CONV, status: "completed" }),
    { type: "finish" },
  ])

  // Durdurulan tur: durdurmadan sonra part gelmez; yalnız durum ve finish.
  const sp = id()
  await write("stopped", [
    { type: "start" },
    toolInputAvailable(sp, "lookupProducts", { items: [] }),
    dataPart("lookup-progress", { id: sp, phase: "search", done: 3, total: 12 }),
    dataPart("conversation-status", { id: CONV, status: "awaiting" }),
    { type: "finish" },
  ])

  await write("error", [
    { type: "start" },
    { type: "error", errorText: "Asistan şu an cevap veremiyor. Lütfen biraz sonra tekrar deneyin." },
  ])

  writeFileSync(
    join(dir, "quota-402.json"),
    JSON.stringify(
      { error: "quota_exceeded", metric: "textMessages", resetAt: "2027-01-01T00:00:00.000Z", plan: "free" },
      null,
      2,
    ) + "\n",
  )
  console.log(`fikstürler → ${dir}`)
}

void main()
