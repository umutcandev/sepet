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

function jpeg(b: Uint8Array): MetadataCheck {
  let i = 2
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return "unknown"
    const marker = b[i + 1]
    if (marker === 0xff) {
      i += 1
      continue
    }
    // Görüntü verisi başladı: APPn bölümleri hep bundan önce gelir.
    if (marker === 0xda || marker === 0xd9) return "clean"
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2
      continue
    }
    const len = (b[i + 2] << 8) | b[i + 3]
    if (len < 2) return "unknown"
    if (marker === 0xe1) {
      if (ascii(b, i + 4, 6) === "Exif\0\0" || ascii(b, i + 4, XMP_ID.length) === XMP_ID) {
        return "metadata"
      }
    }
    // APP13: Photoshop/IPTC. APP2 MPF: ikincil görüntüler (EXIF'leriyle) SOS'tan sonra gelir.
    if (marker === 0xed) return "metadata"
    if (marker === 0xe2 && ascii(b, i + 4, 4) === "MPF\0") return "metadata"
    i += 2 + len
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

/** JPEG için dosyanın başı, PNG/WebP için dosyanın tamamı. */
export function embeddedMetadata(bytes: Uint8Array, type: ImageType): MetadataCheck {
  if (type === "image/jpeg") return jpeg(bytes)
  if (type === "image/png") return png(bytes)
  return webp(bytes)
}
