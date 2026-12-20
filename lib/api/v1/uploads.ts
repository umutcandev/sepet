import type { CompleteError, UploadKind } from "@/lib/storage/direct-upload"

export function uploadKind(raw: string): UploadKind | null {
  return raw === "receipt" || raw === "avatar" ? raw : null
}

export const UPLOAD_ERRORS: Record<CompleteError, { status: number; message?: string }> = {
  not_found: { status: 404 },
  not_uploaded: { status: 409 },
  size_mismatch: { status: 422 },
  invalid_type: { status: 415, message: "Sadece JPEG / PNG / WebP fotoğraf kabul ediliyor." },
  has_metadata: { status: 422 },
  unreadable_image: { status: 422 },
  changed: { status: 409 },
}
