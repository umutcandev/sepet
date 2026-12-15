import { test } from "node:test"
import assert from "node:assert/strict"

process.env.AUTH_SECRET ??= "test-secret"
process.env.UPSTASH_REDIS_REST_URL ??= "https://example.upstash.io"
process.env.UPSTASH_REDIS_REST_TOKEN ??= "test"
process.env.DATABASE_URL ??= "postgres://u:p@localhost/db"

const h = await import("./helpers")

test("birimler toleranslı normalize edilir", () => {
  assert.equal(h.normalizeUnit("lt"), "l")
  assert.equal(h.normalizeUnit("Litre"), "l")
  assert.equal(h.normalizeUnit("gr."), "g")
  assert.equal(h.normalizeUnit("pcs"), "adet")
  assert.equal(h.normalizeUnit("KG"), "kg")
  assert.equal(h.normalizeUnit("KILO"), "kg")
  assert.equal(h.normalizeUnit("LITRE"), "l")
  assert.equal(h.normalizeUnit("MILILITRE"), "ml")
  assert.equal(h.normalizeUnit("ŞIŞE"), "adet")
  assert.equal(h.normalizeUnit("bilinmeyen"), "adet")
  assert.equal(h.normalizeUnit(undefined), "adet")
})

test("arama terimi verilmezse addan türetilir", () => {
  assert.equal(h.searchTermFor("Beyaz Peynir", "beyaz peynir"), "beyaz peynir")
  assert.equal(h.searchTermFor("Süt", "  "), "süt")
})

test("yarıçap en yakın üst seçeneğe yuvarlanır", () => {
  assert.equal(h.nearestRadius(undefined), 5)
  assert.equal(h.nearestRadius(2), 3)
  assert.equal(h.nearestRadius(10), 10)
})

test("sayfa imleci gidiş-dönüş, bozuk imleç 0", () => {
  assert.equal(h.decodeCursor(h.encodeCursor(40)), 40)
  assert.equal(h.decodeCursor("!!bozuk"), 0)
  assert.equal(h.decodeCursor(undefined), 0)
})

test("Türkiye dışı ve ters koordinat ayrı hata kodu verir", () => {
  assert.throws(() => h.assertTurkey(48.85, 2.35), (e: { code?: string }) => e.code === "konum_turkiye_disinda")
  assert.throws(() => h.assertTurkey(29.03, 40.99), (e: { code?: string }) => e.code === "koordinatlar_ters")
  assert.doesNotThrow(() => h.assertTurkey(40.99, 29.03))
})
