import assert from "node:assert/strict"
import { afterEach, beforeEach, describe, test } from "node:test"

import type { LocationContext } from "@/lib/location/context"
import { searchBatch } from "./api"

const LOC: LocationContext = {
  latitude: 41.0082,
  longitude: 28.9784,
  distance: 5,
  depots: [],
}

type Query = { key: string; variants: string[] }
type Line = Record<string, unknown>

const ok = (key: string, usedVariant: string | null = "süt"): Line => ({
  key,
  ok: true,
  usedVariant,
  pageSize: 24,
  pages: 3,
  items: [],
  total: 0,
  hasMore: false,
  stale: false,
})

const fail = (key: string, code: string): Line => ({
  key,
  ok: false,
  error: { code, retryable: code === "upstream_timeout" },
})

const ndjson = (lines: Line[]) =>
  new Response(lines.map((l) => JSON.stringify(l)).join("\n") + "\n", {
    status: 200,
    headers: { "Content-Type": "application/x-ndjson" },
  })

/** Sahte Kiler: her istekte gelen sorgulara `reply` ile cevap verir. */
function mockKiler(reply: (queries: Query[], call: number) => Response) {
  const calls: Query[][] = []
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const queries = (JSON.parse(String(init.body)) as { queries: Query[] })
      .queries
    calls.push(queries)
    return reply(queries, calls.length)
  }) as typeof fetch
  return calls
}

const realFetch = globalThis.fetch
beforeEach(() => {
  process.env.KILER_URL = "https://kiler.test"
  process.env.KILER_TOKEN = `sepet-test.${"A".repeat(43)}`
})
afterEach(() => {
  globalThis.fetch = realFetch
})

const deadline = () => Date.now() + 30_000

describe("searchBatch", () => {
  test("20'lik parçalara bölünür, sonuçlar sorgu sırasıyla döner", async () => {
    const calls = mockKiler((qs) =>
      ndjson([...qs.map((q) => ok(q.key, q.variants[0])), { done: true }])
    )
    let settled = 0
    const queries = Array.from({ length: 25 }, (_, i) => ({
      variants: [`ürün ${i}`],
    }))
    const results = await searchBatch(queries, LOC, {
      deadline: deadline(),
      onSettled: () => settled++,
    })
    assert.deepEqual(
      calls.map((c) => c.length),
      [20, 5]
    )
    assert.equal(settled, 25)
    results.forEach((r, i) => {
      assert.ok(r.ok)
      assert.equal(r.usedVariant, `ürün ${i}`)
    })
  })

  test("zaman aşımına uğrayan sorgu bir kez yeniden gönderilir", async () => {
    const calls = mockKiler((qs, call) =>
      ndjson([
        ...qs.map((q) =>
          q.key === "1" && call === 1
            ? fail(q.key, "upstream_timeout")
            : ok(q.key)
        ),
        { done: true },
      ])
    )
    let settled = 0
    const results = await searchBatch(
      [{ variants: ["süt"] }, { variants: ["yağ"] }],
      LOC,
      { deadline: deadline(), onSettled: () => settled++ }
    )
    assert.deepEqual(
      calls.map((c) => c.map((q) => q.key)),
      [["0", "1"], ["1"]]
    )
    assert.equal(settled, 2)
    assert.ok(results[1].ok)
  })

  test("akış koparsa satırı gelmeyen sorgu yeniden sorulur", async () => {
    const calls = mockKiler((qs, call) =>
      call === 1
        ? ndjson([ok(qs[0].key)])
        : ndjson([ok(qs[0].key), { done: true }])
    )
    const results = await searchBatch(
      [{ variants: ["süt"] }, { variants: ["yağ"] }],
      LOC,
      { deadline: deadline() }
    )
    // İlk akış "done" olmadan bitti; 2. sorgu ikinci istekte geldi.
    assert.equal(calls.length, 2)
    assert.deepEqual(
      calls[1].map((q) => q.key),
      ["1"]
    )
    assert.ok(results[0].ok && results[1].ok)
  })

  test("geçerli varyantı olmayan sorgu gönderilmez, bad_request sayılır", async () => {
    const calls = mockKiler((qs) =>
      ndjson([...qs.map((q) => ok(q.key)), { done: true }])
    )
    const results = await searchBatch(
      [{ variants: ["a", " "] }, { variants: ["süt"] }],
      LOC,
      { deadline: deadline() }
    )
    assert.deepEqual(
      calls.map((c) => c.map((q) => q.key)),
      [["1"]]
    )
    assert.deepEqual(results[0], { ok: false, code: "bad_request" })
  })

  test("bütün isteğin hatası her sorguya geçer, tekrar denenmez", async () => {
    for (const [status, code, expected] of [
      [429, "rate_limited", "rate_limited"],
      // Bütün isteğin 400'ü bir sorgunun "bulunamadı"sı değildir.
      [400, "bad_request", "internal"],
    ] as const) {
      const calls = mockKiler(
        () =>
          new Response(
            JSON.stringify({
              error: { code, message: "x", retryable: false },
              requestId: "r1",
            }),
            { status, headers: { "Content-Type": "application/json" } }
          )
      )
      const results = await searchBatch(
        [{ variants: ["süt"] }, { variants: ["yağ"] }],
        LOC,
        { deadline: deadline() }
      )
      assert.equal(calls.length, 1)
      for (const r of results)
        assert.deepEqual(r, { ok: false, code: expected })
    }
  })
})
