import { z } from "zod"

import {
  basketApprovalPayloadSchema,
  receiptApprovalPayloadSchema,
} from "@/lib/assistant/approval-schemas"
import { REPORT_NOTE_MAX, REPORT_REASONS } from "@/lib/reports/reasons"

// JSON Schema'lar buradan üretilir (pnpm api:schemas).
// Yalnız ekle: alanı kaldırmak/yeniden adlandırmak kırıcıdır, gerekiyorsa /api/v2.

const uuid = z.uuid()
const offset = z.coerce.number().int().min(0).max(100_000).default(0)
const query = z.string().trim().min(1).max(100).optional()
const idList = z.object({ ids: z.array(uuid).min(1).max(500) })

export const errorSchema = z.object({
  error: z.string(),
  message: z.string().optional(),
})

export const profilePatchSchema = z.object({ name: z.string().max(200) })

export const avatarSetSchema = z.object({ publicUrl: z.string().max(2048) })

export const locationPutSchema = z.object({
  lat: z.number(),
  lng: z.number(),
  distance: z.number().int().min(1).max(10),
  label: z.string().max(300).nullable(),
  depotIds: z.array(z.string().max(64)).max(500),
})

export const conversationListQuery = z.object({
  offset,
  sort: z.enum(["date_desc", "date_asc", "name_asc", "name_desc"]).optional(),
  starred: z.enum(["true", "false"]).optional(),
  q: query,
})

export const conversationPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(100).optional(),
    starred: z.boolean().optional(),
  })
  .refine((v) => v.title !== undefined || v.starred !== undefined)

export const idListSchema = idList

export const selectionSchema = z.object({
  toolCallId: z.string().min(1).max(64),
  itemIndex: z.number().int().min(0).max(199),
  productIds: z.array(z.string().regex(/^[A-Za-z0-9_-]{1,32}$/)).min(1).max(80),
})

export const reportCreateSchema = z.object({
  toolCallId: z.string().min(1).max(64),
  reason: z.enum(REPORT_REASONS),
  note: z.string().trim().max(REPORT_NOTE_MAX).nullable().optional(),
})

export const shareCreateSchema = z.object({
  anonymous: z.boolean(),
  hideImages: z.boolean().optional(),
})

export const sharePatchSchema = z
  .object({ anonymous: z.boolean().optional(), hideImages: z.boolean().optional() })
  .refine((v) => v.anonymous !== undefined || v.hideImages !== undefined)

export const basketListQuery = z.object({
  offset,
  sort: z.enum(["date_desc", "date_asc", "name_asc", "name_desc"]).optional(),
  q: query,
})

export const receiptListQuery = z.object({
  offset,
  sort: z.enum(["date_desc", "date_asc", "market_asc", "market_desc"]).optional(),
  q: query,
})

/** Sohbetteki karttan kayıt: fiyat ve eşleşmeler istemciden değil sohbet kaydından okunur. */
export const saveFromConversationSchema = z.object({
  conversationId: uuid,
  toolCallId: z.string().min(1).max(64),
  name: z.string().trim().max(120).nullable().optional(),
})

export const recordKindSchema = z.enum(["basket", "receipt"])

export const sharedLinksDeleteSchema = z.object({
  scope: z.enum(["all", "conversation", "basket", "receipt"]),
})

export const dataKindSchema = z.enum(["conversations", "baskets", "receipts"])

export const uploadSignSchema = z.object({
  contentType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  size: z.number().int().positive(),
})

export const uploadSignResponseSchema = z.object({
  uploadId: z.string(),
  uploadUrl: z.url(),
  /** PUT isteğine aynen eklenecek başlıklar. */
  headers: z.record(z.string(), z.string()),
  expiresAt: z.iso.datetime(),
})

export const uploadCompleteResponseSchema = z.object({
  key: z.string(),
  publicUrl: z.url(),
})

/** Sohbet turu (POST /api/assistant/chat), uygulama biçimi: geçmişi sunucu yükler. */
export const chatTurnSchema = z.object({
  conversationId: uuid.optional(),
  message: z.object({
    id: z.string().min(1).max(100),
    role: z.literal("user"),
    parts: z.array(z.record(z.string(), z.unknown())).max(20),
    metadata: z.unknown().optional(),
  }),
})

export const appConfigSchema = z.object({
  minVersionCode: z.number().int(),
  latestVersionCode: z.number().int(),
  maintenance: z.boolean(),
  message: z.string().nullable(),
})

export const pageEnvelopeSchema = z.object({
  items: z.array(z.unknown()),
  hasMore: z.boolean(),
  nextOffset: z.number().int().nullable(),
})

export const API_SCHEMAS = {
  error: errorSchema,
  "page-envelope": pageEnvelopeSchema,
  "profile-patch": profilePatchSchema,
  "avatar-set": avatarSetSchema,
  "location-put": locationPutSchema,
  "conversation-list-query": conversationListQuery,
  "conversation-patch": conversationPatchSchema,
  "id-list": idListSchema,
  selection: selectionSchema,
  "report-create": reportCreateSchema,
  "share-create": shareCreateSchema,
  "share-patch": sharePatchSchema,
  "basket-list-query": basketListQuery,
  "receipt-list-query": receiptListQuery,
  "save-from-conversation": saveFromConversationSchema,
  "shared-links-delete": sharedLinksDeleteSchema,
  "upload-sign": uploadSignSchema,
  "upload-sign-response": uploadSignResponseSchema,
  "upload-complete-response": uploadCompleteResponseSchema,
  "chat-turn": chatTurnSchema,
  "basket-approval-payload": basketApprovalPayloadSchema,
  "receipt-approval-payload": receiptApprovalPayloadSchema,
  "app-config": appConfigSchema,
} as const
