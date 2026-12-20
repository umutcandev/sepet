-- Android hazırlığı: birinci taraf OAuth istemcisi, uygulama girişinin cihaz oturumuna bağlanması,
-- sürdürülebilir sohbet akışı. Not: bu repo'da şema db:push ile uygulanır; bu dosya kayıt amaçlıdır.
ALTER TABLE "oauth_grant" ADD COLUMN IF NOT EXISTS "sessionId" text;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "oauth_grant" ADD CONSTRAINT "oauth_grant_sessionId_user_session_id_fk" FOREIGN KEY ("sessionId") REFERENCES "public"."user_session"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "oauth_grant_session_idx" ON "oauth_grant" USING btree ("sessionId");--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN IF NOT EXISTS "activeStreamId" text;--> statement-breakpoint
ALTER TABLE "conversation" ADD COLUMN IF NOT EXISTS "activeStreamAt" timestamp;
