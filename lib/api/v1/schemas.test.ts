import { test } from "node:test"
import assert from "node:assert/strict"

import {
  chatTurnSchema,
  conversationListQuery,
  reportCreateSchema,
  saveFromConversationSchema,
} from "./schemas"

const conv = "0b6f1a52-6a77-4c9e-9a51-2f7a4f0c1d2e"

test("sohbet turu: { conversationId, message } biçimi; yalnız kullanıcı mesajı, id zorunlu", () => {
  assert.ok(
    chatTurnSchema.safeParse({
      conversationId: conv,
      message: { id: "m1", role: "user", parts: [{ type: "text", text: "2 ekmek" }] },
    }).success,
  )
  assert.ok(chatTurnSchema.safeParse({ message: { id: "m1", role: "user", parts: [] } }).success, "yeni sohbet")
  assert.ok(!chatTurnSchema.safeParse({ message: { role: "user", parts: [] } }).success, "id'siz tekrar korumasız")
  assert.ok(!chatTurnSchema.safeParse({ message: { id: "m1", role: "assistant", parts: [] } }).success)
  assert.ok(!chatTurnSchema.safeParse({ conversationId: "x", message: { id: "m1", role: "user", parts: [] } }).success)
})

test("liste sorgusu: offset sayıya çevrilir, varsayılan 0", () => {
  const q = conversationListQuery.parse({ starred: "true" })
  assert.equal(q.offset, 0)
  assert.equal(conversationListQuery.parse({ offset: "30" }).offset, 30)
  assert.ok(!conversationListQuery.safeParse({ offset: "-1" }).success)
})

test("sohbetten kayıt: toolCallId zorunlu", () => {
  assert.ok(saveFromConversationSchema.safeParse({ conversationId: conv, toolCallId: "abc" }).success)
  assert.ok(!saveFromConversationSchema.safeParse({ conversationId: conv }).success)
})

test("yanıt bildirme: sebep listeden, toolCallId zorunlu, not isteğe bağlı ve sınırlı", () => {
  const base = { toolCallId: "abc", reason: "offensive" }
  assert.ok(reportCreateSchema.safeParse(base).success)
  assert.ok(reportCreateSchema.safeParse({ ...base, note: null }).success)
  assert.ok(reportCreateSchema.safeParse({ ...base, note: "a".repeat(500) }).success)
  assert.ok(!reportCreateSchema.safeParse({ ...base, note: "a".repeat(501) }).success)
  assert.ok(!reportCreateSchema.safeParse({ ...base, reason: "spam" }).success)
  assert.ok(!reportCreateSchema.safeParse({ reason: "offensive" }).success)
})
