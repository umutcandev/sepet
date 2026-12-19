import { test } from "node:test"
import assert from "node:assert/strict"

import { embeddedMetadata } from "./image-metadata"

const bytes = (...parts: Array<number[] | string>) =>
  new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)))

const seg = (marker: number, payload: Array<number[] | string>) => {
  const body = bytes(...payload)
  const len = body.length + 2
  return [0xff, marker, len >> 8, len & 0xff, ...body]
}

// SOS başlığı + sıkıştırılmış veri (doldurulmuş 0xFF00 ve RST dahil) + EOI.
const SCAN = [0xff, 0xda, 0x00, 0x02, 0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]
const EOI = [0xff, 0xd9]
const SOS = [...SCAN, ...EOI]

test("JPEG: EOI'den sonra veri, taramalar arası EXIF ve EOI'siz dosya", () => {
  const exif = seg(0xe1, ["Exif\0\0", [0x4d, 0x4d]])
  assert.equal(embeddedMetadata(bytes([0xff, 0xd8], SCAN, EOI, [0xff, 0xd8], exif, SOS), "image/jpeg"), "unknown")
  assert.equal(embeddedMetadata(bytes([0xff, 0xd8], SCAN, exif, SCAN, EOI), "image/jpeg"), "metadata")
  assert.equal(embeddedMetadata(bytes([0xff, 0xd8], SCAN), "image/jpeg"), "unknown")
  assert.equal(embeddedMetadata(bytes([0xff, 0xd8], SCAN, SCAN, EOI), "image/jpeg"), "clean")
})

test("JPEG: APP0 (JFIF) temiz, APP1 Exif ve XMP metadata, APP13 IPTC metadata", () => {
  const jfif = seg(0xe0, ["JFIF\0", [1, 1, 0, 0, 1, 0, 1, 0, 0]])
  assert.equal(embeddedMetadata(bytes([0xff, 0xd8], jfif, SOS), "image/jpeg"), "clean")
  assert.equal(
    embeddedMetadata(bytes([0xff, 0xd8], jfif, seg(0xe1, ["Exif\0\0", [0x4d, 0x4d]]), SOS), "image/jpeg"),
    "metadata",
  )
  assert.equal(
    embeddedMetadata(bytes([0xff, 0xd8], seg(0xe1, ["http://ns.adobe.com/xap/1.0/\0<x/>"]), SOS), "image/jpeg"),
    "metadata",
  )
  assert.equal(embeddedMetadata(bytes([0xff, 0xd8], seg(0xed, ["Photoshop 3.0\0"]), SOS), "image/jpeg"), "metadata")
  assert.equal(embeddedMetadata(bytes([0xff, 0xd8], seg(0xe2, ["MPF\0", [0x4d, 0x4d]]), SOS), "image/jpeg"), "metadata")
  assert.equal(embeddedMetadata(bytes([0xff, 0xd8], seg(0xe2, ["ICC_PROFILE\0"]), SOS), "image/jpeg"), "clean")
})

test("JPEG: SOS'a ulaşılamayan kısa baş belirsiz", () => {
  const big = [0xff, 0xe2, 0xff, 0xff]
  assert.equal(embeddedMetadata(bytes([0xff, 0xd8], big, new Array(100).fill(0)), "image/jpeg"), "unknown")
})

const chunk = (type: string, data: number[] | string = []) => {
  const body = bytes(data)
  const len = body.length
  return [(len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff, ...bytes(type), ...body, 0, 0, 0, 0]
}
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

test("PNG: IDAT'tan önce eXIf ya da XMP metadata, yoksa temiz; sonda eXIf yakalanır", () => {
  const ihdr = chunk("IHDR", new Array(13).fill(0))
  assert.equal(embeddedMetadata(bytes(PNG_SIG, ihdr, chunk("IDAT", [1, 2, 3])), "image/png"), "clean")
  assert.equal(embeddedMetadata(bytes(PNG_SIG, ihdr, chunk("eXIf", [0x4d, 0x4d]), chunk("IDAT")), "image/png"), "metadata")
  assert.equal(
    embeddedMetadata(bytes(PNG_SIG, ihdr, chunk("iTXt", "XML:com.adobe.xmp\0\0\0\0\0<x/>"), chunk("IDAT")), "image/png"),
    "metadata",
  )
  const png = (...chunks: number[][]) => embeddedMetadata(bytes(PNG_SIG, ihdr, ...chunks), "image/png")
  assert.equal(png(chunk("IDAT", [9, 9]), chunk("eXIf", [1]), chunk("IEND")), "metadata")
  assert.equal(png(chunk("IDAT", [9, 9]), chunk("IEND")), "clean")
  assert.equal(png(chunk("IDAT", [9, 9]), chunk("iTXt", "XML:com.adobe.xmp\0\0\0\0\0<x/>"), chunk("IEND")), "metadata")
  assert.equal(png(chunk("IDAT", [9]), chunk("zTXt", "Raw profile type exif\0\0x"), chunk("IEND")), "metadata")
  const bigIdat = Array.from({ length: 40 }, () => chunk("IDAT", new Array(4096).fill(7)))
  assert.equal(png(...bigIdat, chunk("eXIf", new Array(120 * 1024).fill(1)), chunk("IEND")), "metadata")
  assert.equal(png(chunk("IEND")), "unknown")
})

test("WebP: bayrak sıfır olsa da EXIF/XMP chunk'ı, büyük görüntü verisinden sonra da yakalanır", () => {
  const vp8 = (n: number) => bytes("VP8 ", [n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, 0], new Array(n).fill(3))
  const exif = bytes("EXIF", [2, 0, 0, 0], [0x4d, 0x4d])
  const file = (...chunks: Uint8Array[]) => bytes("RIFF", [0, 0, 0, 0], "WEBP", ...chunks.map((c) => [...c]))
  assert.equal(embeddedMetadata(file(vp8(4)), "image/webp"), "clean")
  assert.equal(embeddedMetadata(file(vp8(4), exif), "image/webp"), "metadata")
  assert.equal(embeddedMetadata(file(vp8(200 * 1024), exif), "image/webp"), "metadata")
})

test("WebP: basit biçim temiz, VP8X bayrakları EXIF/XMP'yi söyler", () => {
  const riff = (fourcc: string, flags = 0) => bytes("RIFF", [0, 0, 0, 0], "WEBP", fourcc, [10, 0, 0, 0, flags, 0, 0, 0])
  assert.equal(embeddedMetadata(riff("VP8 "), "image/webp"), "clean")
  assert.equal(embeddedMetadata(riff("VP8X", 0x10), "image/webp"), "clean")
  assert.equal(embeddedMetadata(riff("VP8X", 0x08), "image/webp"), "metadata")
  assert.equal(embeddedMetadata(riff("VP8X", 0x04), "image/webp"), "metadata")
})

test("gerçek dosyalar: sharp ile EXIF'li ve temiz JPEG/PNG/WebP", async () => {
  const sharp = (await import("sharp")).default
  const base = () => sharp({ create: { width: 64, height: 48, channels: 3, background: "#c33" } })
  const exif = { IFD0: { Copyright: "test", Make: "Sepet" } }
  for (const [type, enc] of [
    ["image/jpeg", (s: ReturnType<typeof base>) => s.jpeg()],
    ["image/png", (s: ReturnType<typeof base>) => s.png()],
    ["image/webp", (s: ReturnType<typeof base>) => s.webp()],
  ] as const) {
    const clean = new Uint8Array(await enc(base()).toBuffer())
    const tagged = new Uint8Array(await enc(base()).withExif(exif).toBuffer())
    assert.equal(embeddedMetadata(clean, type), "clean", `${type} temiz`)
    assert.equal(embeddedMetadata(tagged, type), "metadata", `${type} EXIF'li`)
  }
})
