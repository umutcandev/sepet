// Baytlar sunucuya gelmediği için EXIF/XMP temizlenemez; varsa yükleme reddedilir.
// unknown: okunan baytlarda karar verilemedi (bozuk ya da çok büyük başlık).

export type MetadataCheck = "clean" | "metadata" | "unknown"

type ImageType = "image/jpeg" | "image/png" | "image/webp"

const XMP_ID = "http://ns.adobe.com/xap/1.0/"

function ascii(b: Uint8Array, from: number, len: number): string {
  if (from + len > b.length) return ""
  return String.fromCharCode(...b.subarray(from, from + len))
}

function u32be(b: Uint8Array, i: number): number {
  return ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0
}

// Sıkıştırılmış veride 0xFF hep 0x00 ya da RST (D0-D7) ile gelir; başka bir FFxx bir işaretçidir.
function skipScan(b: Uint8Array, i: number): number {
  while (i + 1 < b.length) {
    if (b[i] === 0xff && b[i + 1] !== 0x00 && (b[i + 1] < 0xd0 || b[i + 1] > 0xd7)) return i
    i++
  }
  return b.length
}

// Dosyanın tamamı gezilir: taramalar arasındaki APPn de, EOI'den sonra eklenmiş veri de görülür.
function jpeg(b: Uint8Array): MetadataCheck {
  let i = 2
  while (i + 2 <= b.length) {
    if (b[i] !== 0xff) return "unknown"
    const marker = b[i + 1]
    if (marker === 0xff) {
      i += 1
      continue
    }
    if (marker === 0xd9) return i + 2 === b.length ? "clean" : "unknown"
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2
      continue
    }
    if (i + 4 > b.length) return "unknown"
    const len = (b[i + 2] << 8) | b[i + 3]
    if (len < 2) return "unknown"
    if (marker === 0xe1) {
      if (ascii(b, i + 4, 6) === "Exif\0\0" || ascii(b, i + 4, XMP_ID.length) === XMP_ID) {
        return "metadata"
      }
    }
    // APP13: Photoshop/IPTC. APP2 MPF: ikincil görüntüler (EXIF'leriyle) EOI'den sonra gelir.
    if (marker === 0xed) return "metadata"
    if (marker === 0xe2 && ascii(b, i + 4, 4) === "MPF\0") return "metadata"
    i += 2 + len
    if (marker === 0xda) i = skipScan(b, i)
  }
  return "unknown"
}

const PNG_TEXT = new Set(["iTXt", "tEXt", "zTXt"])
const PNG_META_KEYWORDS = ["XML:com.adobe.xmp", "Raw profile type"]

// Metadata IDAT'tan sonra da gelebilir: dosyanın tamamı verilir, bütün chunk'lar gezilir.
function png(b: Uint8Array): MetadataCheck {
  let i = 8
  let sawImage = false
  while (i + 8 <= b.length) {
    const len = u32be(b, i)
    const type = ascii(b, i + 4, 4)
    if (type === "eXIf") return "metadata"
    if (PNG_TEXT.has(type) && PNG_META_KEYWORDS.some((k) => ascii(b, i + 8, k.length) === k)) {
      return "metadata"
    }
    if (type === "IDAT") sawImage = true
    if (type === "IEND") return sawImage ? "clean" : "unknown"
    i += 12 + len
  }
  return sawImage ? "clean" : "unknown"
}

function u32le(b: Uint8Array, i: number): number {
  return (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0
}

// WebP: EXIF/XMP görüntü verisinden sonra gelir ve VP8X bayrakları güvenilmez; bütün chunk'lar gezilir.
function webp(b: Uint8Array): MetadataCheck {
  const first = ascii(b, 12, 4)
  if (first !== "VP8 " && first !== "VP8L" && first !== "VP8X") return "unknown"
  if (first === "VP8X" && b.length >= 21 && b[20] & 0x0c) return "metadata"
  let i = 12
  while (i + 8 <= b.length) {
    const type = ascii(b, i, 4)
    if (type === "EXIF" || type === "XMP ") return "metadata"
    i += 8 + u32le(b, i + 4) + (u32le(b, i + 4) & 1)
  }
  return "clean"
}

/** Dosyanın tamamı verilir. */
export function embeddedMetadata(bytes: Uint8Array, type: ImageType): MetadataCheck {
  if (type === "image/jpeg") return jpeg(bytes)
  if (type === "image/png") return png(bytes)
  return webp(bytes)
}
