-- まだログインしていない人への招待。本人がログインすると、ユーザーを作って行を消す
CREATE TABLE IF NOT EXISTS "organization_invitations" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "organization_id" varchar(36) NOT NULL REFERENCES "organizations"("id"),
  "email" varchar(254) NOT NULL CONSTRAINT "organization_invitations_email_unique" UNIQUE,
  "role" varchar(50) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "organization_invitations_organization_id_idx" ON "organization_invitations" ("organization_id");
