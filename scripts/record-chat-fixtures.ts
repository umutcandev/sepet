// Staging'de gerçek turları kaydedip docs/android/api/fixtures/*.sse'yi günceller: pnpm staging:fixtures
// STAGING_URL, SEPET_TOKEN (pnpm staging:token), isteğe bağlı RECEIPT_IMAGE (EXIF'siz fiş fotoğrafı yolu).
// error.sse ve quota-402.json istenince tetiklenemediği için pnpm api:fixtures'tan gelir.
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const base = (process.env.STAGING_URL ?? "").replace(/\/+$/, "")
const token = process.env.SEPET_TOKEN
if (!base || !token) {
  console.error("STAGING_URL ve SEPET_TOKEN gerekli")
  process.exit(1)
}

const dir = join(process.cwd(), "docs", "android", "api", "fixtures")
const headers = {
  authorization: `Bearer ${token}`,
  "content-type": "application/json",
  "user-agent": "Sepet/0.0.0 (Android 16; staging script)",
}
let seq = 0
const messageId = () => `fx-${Date.now()}-${++seq}`

type Chunk = { type: string; toolCallId?: string; toolName?: string; output?: unknown; data?: unknown }

function parse(sse: string): Chunk[] {
  return sse
    .split("\n\n")
    .map((e) => e.replace(/^data: /, "").trim())
    .filter((d) => d && d !== "[DONE]")
    .flatMap((d) => {
      try {
        return [JSON.parse(d) as Chunk]
      } catch {
        return []
      }
    })
}

function toolOutput<T>(chunks: Chunk[], toolName: string): T {
  const id = chunks.find((c) => c.type === "tool-input-available" && c.toolName === toolName)?.toolCallId
  const out = chunks.find((c) => c.type === "tool-output-available" && c.toolCallId === id)?.output
  if (!out) throw new Error(`${toolName} çıktısı yok`)
  return out as T
}

const conversationOf = (chunks: Chunk[]) =>
  (chunks.find((c) => c.type === "data-conversation-id")?.data as { id?: string } | undefined)?.id

async function turn(
  name: string,
  body: { conversationId?: string; message: Record<string, unknown> },
  opts: { stop?: boolean } = {},
): Promise<Chunk[]> {
  const res = await fetch(`${base}/api/assistant/chat`, {
    method: "POST",
    headers,
    body: JSON.stringify({ ...body, message: { id: messageId(), role: "user", ...body.message } }),
  })
  if (!res.ok || !res.body) throw new Error(`${name}: ${res.status} ${await res.text()}`)
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let text = ""
  let stopSent = false
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    text += value
    const conv = body.conversationId ?? conversationOf(parse(text))
    if (opts.stop && !stopSent && conv) {
      stopSent = true
      await fetch(`${base}/api/v1/conversations/${conv}/stop`, {
        method: "POST",
        headers,
        body: JSON.stringify({ streamId: res.headers.get("x-stream-id") }),
      })
    }
  }
  writeFileSync(join(dir, `${name}.sse`), text)
  console.log(`✓ ${name}.sse`)
  return parse(text)
}

async function json<T>(res: Promise<Response>): Promise<T> {
  const r = await res
  if (!r.ok) throw new Error(`${r.url}: ${r.status} ${await r.text()}`)
  return (await r.json()) as T
}

async function uploadReceipt(path: string): Promise<{ key: string; publicUrl: string; mediaType: string }> {
  const bytes = readFileSync(path)
  const mediaType = path.endsWith(".png") ? "image/png" : path.endsWith(".webp") ? "image/webp" : "image/jpeg"
  const sign = await json<{ uploadId: string; uploadUrl: string; headers: Record<string, string> }>(
    fetch(`${base}/api/v1/uploads/receipt`, {
      method: "POST",
      headers,
      body: JSON.stringify({ contentType: mediaType, size: bytes.length }),
    }),
  )
  // Content-Length'i fetch kendisi yazar.
  const putHeaders = Object.fromEntries(
    Object.entries(sign.headers).filter(([k]) => k.toLowerCase() !== "content-length"),
  )
  const put = await fetch(sign.uploadUrl, { method: "PUT", headers: putHeaders, body: bytes })
  if (!put.ok) throw new Error(`PUT: ${put.status} ${await put.text()}`)
  const done = await json<{ key: string; publicUrl: string }>(
    fetch(`${base}/api/v1/uploads/receipt/${sign.uploadId}/complete`, { method: "POST", headers }),
  )
  return { ...done, mediaType }
}

type DraftItem = { rawName: string; searchQuery: string; quantity: number; unit: string; note?: string | null }

const list = await turn("text-list", {
  message: { parts: [{ type: "text", text: "2 ekmek, 1 lt süt" }] },
})
const conversationId = conversationOf(list)
if (!conversationId) throw new Error("conversation-id gelmedi")
const draft = toolOutput<{ items: DraftItem[] }>(list, "parseShoppingList")
const basketPayload = {
  items: draft.items.map(({ rawName, searchQuery, quantity, unit, note }) => ({ rawName, searchQuery, quantity, unit, note })),
}
const approval = { parts: [{ type: "text", text: "Sepeti onayladım." }], metadata: { kind: "basketApproval", payload: basketPayload } }

await turn("basket-approval", { conversationId, message: approval })
await turn("stopped", { conversationId, message: approval }, { stop: true })

const image = process.env.RECEIPT_IMAGE
if (image) {
  const up = await uploadReceipt(image)
  const analyzed = await turn("receipt-image", {
    message: {
      parts: [
        { type: "file", mediaType: up.mediaType, url: up.publicUrl, filename: up.key },
        { type: "text", text: "" },
      ],
    },
  })
  const a = toolOutput<{
    receiptImageUrl: string
    receiptImageR2Key: string
    analysis: {
      receipt?: {
        marketName: string | null
        purchaseDate: string | null
        totalAmount: number | null
        items: Array<DraftItem & { unitPrice: number | null; totalPrice: number | null }>
      }
    }
  }>(analyzed, "analyzeImage")
  if (!a.analysis.receipt) throw new Error("görsel fiş olarak tanınmadı")
  const r = a.analysis.receipt
  await turn("receipt-approval", {
    conversationId: conversationOf(analyzed),
    message: {
      parts: [{ type: "text", text: "Fişi onayladım." }],
      metadata: {
        kind: "receiptApproval",
        payload: {
          receiptImageUrl: a.receiptImageUrl,
          receiptImageR2Key: a.receiptImageR2Key,
          marketName: r.marketName,
          purchaseDate: r.purchaseDate,
          totalAmount: r.totalAmount,
          items: r.items.map(({ rawName, searchQuery, quantity, unit, unitPrice, totalPrice }) => ({
            rawName,
            searchQuery,
            quantity,
            unit,
            unitPrice,
            totalPrice,
          })),
        },
      },
    },
  })
} else {
  console.log("RECEIPT_IMAGE verilmedi: receipt-image ve receipt-approval atlandı")
}
