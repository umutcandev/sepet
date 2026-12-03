import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { MarketOption, MatchResult } from "@/lib/ai/schemas"
import type { DiscountScopeItem } from "@/lib/kiler/api"
import { annotateDiscountScopes, MAX_SCOPE_CHECKS } from "./discount-scope"

function option(
  market: string,
  depotId: string,
  price: number,
  regularPrice: number | null,
  productId = `${depotId}-p`
): MarketOption {
  return {
    market,
    productId,
    productName: "ürün",
    packagePrice: price,
    packsNeeded: 1,
    effectiveCost: price,
    unitPriceLabel: null,
    depotName: depotId,
    depotId,
    regularPrice,
    imageUrl: null,
  }
}

function match(options: MarketOption[]): MatchResult {
  return {
    rawName: "kalem",
    searchQuery: "kalem",
    quantity: 1,
    unit: "adet",
    bestMatch: null,
    marketPrices: [],
    marketOptions: options,
    alternatives: [],
    lookupStatus: "ok",
    errorMessage: null,
    sizeMismatch: false,
  }
}

describe("annotateDiscountScopes", () => {
  test("yalnız kampanyalı ulusal-zincir seçenekleri sorulur", async () => {
    let asked: DiscountScopeItem[] = []
    const out = await annotateDiscountScopes(
      [
        match([
          option("BİM", "bim-P546", 21.5, 26, "makarna"),
          option("A101", "a101-L213", 30, null, "makarna-a"),
          option("Migros", "migros-6499", 19.9, 35.5, "sut"),
        ]),
        match([option("A101", "a101-C345", 58, 65, "peynir")]),
      ],
      async (items) => {
        asked = items
        return [
          { productId: "makarna", depotId: "bim-P546", scope: "chain" },
          { productId: "peynir", depotId: "a101-C345", scope: "branch" },
        ]
      }
    )
    assert.deepEqual(asked, [
      { productId: "makarna", depotId: "bim-P546", price: 21.5 },
      { productId: "peynir", depotId: "a101-C345", price: 58 },
    ])
    assert.equal(out[0].marketOptions[0].discountScope, "chain")
    assert.equal(out[0].marketOptions[1].discountScope, undefined)
    assert.equal(out[0].marketOptions[2].discountScope, undefined)
    assert.equal(out[1].marketOptions[0].discountScope, "branch")
  })

  test("kampanyalı seçenek yoksa hiçbir istek atılmaz", async () => {
    const input = [match([option("A101", "a101-L213", 30, null)])]
    const out = await annotateDiscountScopes(input, async () => {
      throw new Error("çağrılmamalı")
    })
    assert.equal(out, input)
  })

  test("istek hatası eşleşmeyi düşürmez, kapsam boş kalır", async () => {
    const out = await annotateDiscountScopes(
      [match([option("BİM", "bim-P546", 21.5, 26)])],
      async () => {
        throw new Error("Kiler upstream_unavailable")
      }
    )
    assert.equal(out[0].marketOptions[0].discountScope, undefined)
    assert.equal(out[0].marketOptions.length, 1)
  })

  test("doğrulanamayan kapsam boş kalır", async () => {
    const out = await annotateDiscountScopes(
      [match([option("BİM", "bim-P546", 21.5, 26, "makarna")])],
      async () => [
        { productId: "makarna", depotId: "bim-P546", scope: "unknown" },
      ]
    )
    assert.equal(out[0].marketOptions[0].discountScope, undefined)
  })

  test("aynı ürün-şube bir kez sorulur, tur başına kalem tavanı", async () => {
    let asked = 0
    const many = [
      match([option("BİM", "bim-P546", 10, 12, "tekrar")]),
      match([option("BİM", "bim-P546", 10, 12, "tekrar")]),
      ...Array.from({ length: MAX_SCOPE_CHECKS + 5 }, (_, i) =>
        match([option("BİM", "bim-P546", 10, 12, `p${i}`)])
      ),
    ]
    await annotateDiscountScopes(many, async (items) => {
      asked = items.length
      assert.equal(
        new Set(items.map((it) => `${it.productId}|${it.depotId}`)).size,
        items.length
      )
      return []
    })
    assert.equal(asked, MAX_SCOPE_CHECKS)
  })
})
