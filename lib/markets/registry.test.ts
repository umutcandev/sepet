import { test } from "node:test"
import assert from "node:assert/strict"

import { formatMarketName } from "@/lib/markets/registry"

test("formatMarketName: kayıtlı zincir kanonik ada döner", () => {
  assert.equal(formatMarketName("MİGROS"), "Migros")
  assert.equal(formatMarketName("  A101  "), "A101")
})

test("formatMarketName: büyük harfli kayıtsız ad Türkçe baş harfle yazılır", () => {
  assert.equal(formatMarketName("TOPTAN GIDA MARKET"), "Toptan Gıda Market")
  assert.equal(formatMarketName("YILDIZ ŞARKÜTERİ LTD.ŞTİ."), "Yıldız Şarküteri Ltd.Şti.")
  assert.equal(formatMarketName("KÖFTECİ'NİN YERİ"), "Köfteci'nin Yeri")
  assert.equal(formatMarketName("EKO 24 MARKET"), "Eko 24 Market")
})

test("formatMarketName: karışık harfli ad ve boş değer korunur", () => {
  assert.equal(formatMarketName("Toptan Gıda"), "Toptan Gıda")
  assert.equal(formatMarketName("   "), null)
  assert.equal(formatMarketName(null), null)
})
