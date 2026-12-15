-- Ürün Ara son aramaları: hesaba bağlı, kullanıcı başına en yeni 8 satır (bkz. lib/recent-searches.ts).
-- Not: bu repo'da şema db:push ile uygulanır; bu dosya kayıt amaçlıdır.
CREATE TABLE IF NOT EXISTS "recent_search" (
	"userId" text NOT NULL,
	"queryKey" text NOT NULL,
	"query" text NOT NULL,
	"searchedAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "recent_search_userId_queryKey_pk" PRIMARY KEY("userId","queryKey")
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "recent_search" ADD CONSTRAINT "recent_search_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "recent_search_user_time_idx" ON "recent_search" USING btree ("userId","searchedAt");
