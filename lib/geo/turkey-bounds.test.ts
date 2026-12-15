import { test } from "node:test"
import assert from "node:assert/strict"
import { checkTurkeyLocation, isInTurkey } from "./turkey-bounds"

const INSIDE: Array<[string, number, number]> = [
  ["İstanbul Kadıköy", 40.99, 29.03],
  ["Ankara", 39.93, 32.86],
  ["Edirne", 41.677, 26.555],
  ["Kilis", 36.716, 37.115],
  ["Hopa", 41.39, 41.43],
  ["Ayvalık", 39.32, 26.69],
  ["Bozcaada", 39.835, 26.07],
  ["Gökçeada", 40.16, 25.84],
  ["Kaş", 36.2, 29.64],
  ["Hakkari", 37.57, 43.74],
  ["Doğubayazıt", 39.55, 44.08],
  ["Sinop", 42.02, 35.15],
  ["Antakya", 36.2, 36.16],
  ["Bodrum", 37.035, 27.43],
  ["Marmara Adası", 40.615, 27.62],
  ["Avşa", 40.51, 27.5],
  ["Büyükada", 40.858, 29.12],
]

const OUTSIDE: Array<[string, number, number]> = [
  ["Halep", 36.2, 37.16],
  ["Musul", 36.34, 43.13],
  ["Erivan", 40.18, 44.51],
  ["Batum", 41.64, 41.63],
  ["Midilli", 39.1, 26.55],
  ["Selanik", 40.64, 22.94],
  ["Lefkoşa", 35.18, 33.36],
  ["Burgaz", 42.5, 27.47],
  ["Tebriz", 38.08, 46.29],
  ["Kos", 36.85, 27.15],
  ["Karadeniz açığı", 43.0, 34.0],
]

test("Türkiye içindeki noktalar kabul edilir", () => {
  for (const [name, lat, lng] of INSIDE) assert.ok(isInTurkey(lat, lng), name)
})

test("komşu ülkeler ve açık deniz reddedilir", () => {
  for (const [name, lat, lng] of OUTSIDE) assert.ok(!isInTurkey(lat, lng), name)
})

test("yer değiştirmiş koordinat ayrıca bildirilir", () => {
  assert.deepEqual(checkTurkeyLocation(29.03, 40.99), {
    ok: false,
    reason: "swapped_coordinates",
  })
  assert.deepEqual(checkTurkeyLocation(48.85, 2.35), {
    ok: false,
    reason: "outside_turkey",
  })
  assert.ok(!isInTurkey(Number.NaN, 30))
})
