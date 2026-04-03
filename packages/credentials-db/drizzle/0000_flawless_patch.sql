CREATE TABLE IF NOT EXISTS "integration_credentials" (
	"id" varchar(36) PRIMARY KEY NOT NULL,
	"integration_id" varchar(36) NOT NULL,
	"organization_id" varchar(36) NOT NULL,
	"integration_type" varchar(50) NOT NULL,
	"encrypted_payload" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "integration_credentials_integration_id_unique" UNIQUE("integration_id")
);
