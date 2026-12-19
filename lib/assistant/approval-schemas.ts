import { z } from "zod"

import { UNIT_VALUES } from "@/lib/ai/schemas"
import { MAX_APPROVAL_ITEMS, MAX_ITEM_NAME, MAX_SEARCH_QUERY } from "./approval-limits"

// Onay turu kontratı (web ve uygulama): mesaj metadata'sı { kind: "basketApproval" | "receiptApproval", payload }.

// Onay payload'ları client'tan ham JSON olarak gelir; hesaba girmeden önce
// runtime'da doğrula (TS cast yeterli değil). quantity/fiyatlar sonlu sayı
// olmalı — NaN/Infinity/negatif değerler kayıtlı veriyi bozmasın.
const finiteNum = z.number().refine(Number.isFinite, "sonlu sayı olmalı")
const unitSchema = z.enum(UNIT_VALUES)

// Boyut tavanları (bkz. lib/assistant/approval-limits.ts). Kalem sayısı
// aşılırsa istek reddedilir; metin alanları sessizce kırpılır (kartlardaki
// bir giriş alanı sınırı kaçırsa bile onay reddedilmesin). Kalem metinlerinin
// prompt'a güvenli basılması lib/ai/prompts.ts'te.
const cappedText = (max: number) =>
  z.string().transform((s) => s.slice(0, max))

export const basketApprovalPayloadSchema = z.object({
  items: z
    .array(
      z.object({
        rawName: cappedText(MAX_ITEM_NAME),
        searchQuery: cappedText(MAX_SEARCH_QUERY),
        quantity: finiteNum.refine((n) => n >= 0, "negatif olamaz"),
        unit: unitSchema,
        // Eşleştirme modeline giden tercih notu. Prompt'a tek satır olarak
        // basıldığından uzunluğu sınırlı.
        note: z.string().max(200).nullish(),
      }),
    )
    .max(MAX_APPROVAL_ITEMS),
})

export const receiptApprovalPayloadSchema = z.object({
  receiptImageUrl: z.string().max(2048),
  receiptImageR2Key: z.string().max(512),
  marketName: cappedText(MAX_ITEM_NAME).nullable(),
  purchaseDate: z.string().max(64).nullable(),
  totalAmount: finiteNum.nullable(),
  items: z
    .array(
      z.object({
        rawName: cappedText(MAX_ITEM_NAME),
        searchQuery: cappedText(MAX_SEARCH_QUERY),
        quantity: finiteNum.refine((n) => n >= 0, "negatif olamaz"),
        unit: unitSchema,
        unitPrice: finiteNum.nullable(),
        totalPrice: finiteNum.nullable(),
      }),
    )
    .max(MAX_APPROVAL_ITEMS),
})
