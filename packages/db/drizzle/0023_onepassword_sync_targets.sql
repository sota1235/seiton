-- 1Password インテグレーションの同期対象アイテム（spec-integration-1password.md §5.4）。
--
-- スキャナが同期タグ付きのアイテムを「同期候補（pending）」として登録し、
-- ユーザーの承認（approved）で初めて identity_locations への同期対象になる。
-- インテグレーション切断時に意味を持たないため integration_id は ON DELETE CASCADE。

CREATE TABLE "onepassword_sync_targets" (
  "id" varchar(36) PRIMARY KEY NOT NULL,
  "organization_id" varchar(36) NOT NULL,
  "integration_id" varchar(36) NOT NULL,
  "vault_id" varchar(36) NOT NULL,
  "item_id" varchar(36) NOT NULL,
  "vault_name" varchar(200) NOT NULL,
  "item_title" varchar(200) NOT NULL,
  "status" varchar(50) DEFAULT 'pending' NOT NULL,
  "first_detected_at" timestamp with time zone DEFAULT now() NOT NULL,
  "last_seen_at" timestamp with time zone,
  "last_tagged_at" timestamp with time zone,
  "missing_since" timestamp with time zone,
  "approved_by_user_id" varchar(36),
  "approved_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "onepassword_sync_targets" ADD CONSTRAINT "onepassword_sync_targets_organization_id_organizations_id_fk"
  FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "onepassword_sync_targets" ADD CONSTRAINT "onepassword_sync_targets_integration_id_integrations_id_fk"
  FOREIGN KEY ("integration_id") REFERENCES "public"."integrations"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "onepassword_sync_targets" ADD CONSTRAINT "onepassword_sync_targets_approved_by_user_id_users_id_fk"
  FOREIGN KEY ("approved_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "onepassword_sync_targets_integration_item_unique"
  ON "onepassword_sync_targets" USING btree ("integration_id", "item_id");
--> statement-breakpoint
CREATE INDEX "idx_onepassword_sync_targets_org_integration_status"
  ON "onepassword_sync_targets" USING btree ("organization_id", "integration_id", "status");
