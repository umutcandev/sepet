-- MCP: OAuth yetkilendirme sunucusu + çağrı metrikleri (bkz. lib/oauth, lib/mcp).
-- Not: bu repo'da şema db:push ile uygulanır; bu dosya kayıt amaçlıdır.
CREATE TABLE IF NOT EXISTS "oauth_client" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"clientId" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"logoUri" text,
	"redirectUris" jsonb NOT NULL,
	"secretHash" text,
	"metadata" jsonb,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"lastUsedAt" timestamp
);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "oauth_client_client_id_idx" ON "oauth_client" USING btree ("clientId");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "oauth_grant" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"userId" text NOT NULL,
	"clientId" text NOT NULL,
	"clientName" text NOT NULL,
	"scopes" jsonb NOT NULL,
	"resource" text NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"lastUsedAt" timestamp,
	"revokedAt" timestamp,
	"revokedReason" text
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "oauth_grant" ADD CONSTRAINT "oauth_grant_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "oauth_grant_user_idx" ON "oauth_grant" USING btree ("userId","createdAt" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "oauth_grant_user_client_idx" ON "oauth_grant" USING btree ("userId","clientId");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "oauth_token" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"grantId" uuid NOT NULL,
	"kind" text NOT NULL,
	"tokenHash" text NOT NULL,
	"familyId" uuid NOT NULL,
	"expiresAt" timestamp NOT NULL,
	"usedAt" timestamp,
	"createdAt" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "oauth_token" ADD CONSTRAINT "oauth_token_grantId_oauth_grant_id_fk" FOREIGN KEY ("grantId") REFERENCES "public"."oauth_grant"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "oauth_token_hash_idx" ON "oauth_token" USING btree ("tokenHash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "oauth_token_grant_idx" ON "oauth_token" USING btree ("grantId");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "oauth_token_family_idx" ON "oauth_token" USING btree ("familyId");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "oauth_token_expires_idx" ON "oauth_token" USING btree ("expiresAt");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mcp_call_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"userId" text NOT NULL,
	"grantId" uuid,
	"clientName" text,
	"tool" text NOT NULL,
	"status" text NOT NULL,
	"errorCode" text,
	"costUnits" integer DEFAULT 0 NOT NULL,
	"durationMs" integer NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "mcp_call_log" ADD CONSTRAINT "mcp_call_log_userId_user_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mcp_call_log_user_idx" ON "mcp_call_log" USING btree ("userId","createdAt" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mcp_call_log_created_idx" ON "mcp_call_log" USING btree ("createdAt");
