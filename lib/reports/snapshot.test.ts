import { test } from "node:test"
import assert from "node:assert/strict"

import { ANSWER_MAX, EMPTY_ANSWER, answerSnapshot, cleanText, promptSnapshot } from "./snapshot"

const list = (n: number) => ({
  type: "tool-parseShoppingList",
  toolCallId: "t",
  state: "output-available",
  output: {
    items: Array.from({ length: n }, (_, i) => ({
      name: `ürün ${i}`,
      quantity: 1,
      unit: "adet",
      searchQuery: "ürün",
      note: null,
    })),
  },
})

test("metin başta, düşünme metni ve kartlar da var", () => {
  const out = answerSnapshot([
    list(1),
    { type: "reasoning", text: "düşünce metni" },
    { type: "text", text: "cevap metni" },
  ])
  const at = ["cevap metni", "düşünce metni", "ürün 0"].map((s) => out.indexOf(s))
  assert.ok(at.every((i) => i >= 0), out)
  assert.deepEqual(at, [...at].sort((a, b) => a - b))
  assert.equal(out.split("cevap metni").length, 2, "metin bir kez yazılır")
})

test("çok uzun tabloda metin korunur", () => {
  const out = answerSnapshot([list(2000), { type: "text", text: "cevap metni" }])
  assert.ok(out.includes("cevap metni"))
  assert.equal(out.length, ANSWER_MAX)
})

test("görünür içerik yoksa yer tutucu", () => {
  assert.equal(answerSnapshot([]), EMPTY_ANSWER)
})

test("kullanıcı mesajında görsel adresi kopyaya girmez", () => {
  const out = promptSnapshot([
    { type: "text", text: "Bu görseli analiz et" },
    { type: "file", mediaType: "image/jpeg", url: "https://cdn.example.com/receipts/u1/a.jpg" } as never,
  ])
  assert.ok(out.includes("Bu görseli analiz et"))
  assert.ok(out.includes("[Görsel]"))
  assert.ok(!out.includes("cdn.example.com"))
})

test("Postgres'in reddettiği karakterler temizlenir, emoji kalır", () => {
  assert.equal(cleanText("a\u0000b\ud83d"), "ab")
  assert.equal(cleanText("a😀"), "a😀")
})
