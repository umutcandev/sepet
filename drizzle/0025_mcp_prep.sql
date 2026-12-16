-- MCP hazırlığı (Faz 0): görselsiz fiş, sohbet kaynağı, MCP fiyat sorgusu sayacı.
-- Not: bu repo'da şema db:push ile uygulanır; bu dosya kayıt amaçlıdır.
ALTER TABLE "receipt" ALTER COLUMN "imageUrl" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "receipt" ALTER COLUMN "imageR2Key" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "receipt" ALTER COLUMN "ocrModel" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "receipt" ADD COLUMN IF NOT EXISTS "source" text DEFAULT 'web_ocr' NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN IF NOT EXISTS "source" text DEFAULT 'web' NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN IF NOT EXISTS "clientName" text;--> statement-breakpoint
ALTER TABLE "usage_counter" ADD COLUMN IF NOT EXISTS "mcpLookups" integer DEFAULT 0 NOT NULL;
