import { test } from "node:test"
import assert from "node:assert/strict"

import { reportToolCallId } from "./target"

const tool = (toolCallId: string, state: string) => ({ type: "tool-parseShoppingList", toolCallId, state })

test("çıktısı gelmiş son adım seçilir", () => {
  assert.equal(
    reportToolCallId([
      tool("a", "output-available"),
      tool("b", "output-available"),
      { type: "text" },
    ]),
    "b",
  )
})

test("yarım kalan adım atlanır, hata veren adım kabul edilir", () => {
  assert.equal(reportToolCallId([tool("a", "output-available"), tool("b", "input-available")]), "a")
  assert.equal(reportToolCallId([tool("a", "output-available"), tool("b", "output-error")]), "b")
})

test("bitmiş adım yoksa null", () => {
  assert.equal(reportToolCallId([]), null)
  assert.equal(reportToolCallId([{ type: "reasoning" }, tool("a", "input-available")]), null)
})
