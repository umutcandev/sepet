-- Kullanıcının bildirdiği asistan yanıtları (metin kopyası, 90 gün saklanır).
-- Not: bu repo'da şema db:push ile uygulanır; bu dosya kayıt amaçlıdır.
CREATE TABLE IF NOT EXISTS "content_report" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"userId" text NOT NULL,
	"messageId" uuid,
	"source" text NOT NULL,
	"reason" text NOT NULL,
	"note" text,
	"prompt" text,
	"answer" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "content_report" ADD CONSTRAINT "content_report_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "content_report" ADD CONSTRAINT "content_report_messageId_conversation_message_id_fk" FOREIGN KEY ("messageId") REFERENCES "public"."conversation_message"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "content_report_message_idx" ON "content_report" USING btree ("messageId");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "content_report_user_idx" ON "content_report" USING btree ("userId");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "content_report_created_idx" ON "content_report" USING btree ("createdAt");
