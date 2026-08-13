# データベーススキーマ詳細仕様

ORM: Drizzle ORM / DB: PostgreSQL 16
スキーマ定義は `packages/db/schema/` に配置し、全サービスから共通利用する。

---

## テーブル一覧

| テーブル名 | 概要 |
| --- | --- |
| `organizations` | テナント（組織）情報 |
| `users` | ユーザー情報 |
| `integrations` | 外部サービスとの接続設定 |
| `identity_locations` | NHI の所在（サービス / タイプの FK 化は `docs/spec-location-service-type.md` 参照） |
| `service_presets` / `services` | Credential / Location 共通のサービス定義（プリセット + 組織別）。詳細は `docs/spec-unified-service.md` |
| `credential_key_type_presets` / `credential_key_types` | サービス配下のキータイプ（プリセット + 組織カスタム）。詳細は `docs/spec-unified-service.md` |
| `location_type_presets` / `location_types` | サービス配下のロケーションタイプ（プリセット + 組織カスタム）。詳細は `docs/spec-unified-service.md` |
| `identity_credentials` | NHI の実態 |
| `nhi_links` | Location と Credential の紐付け |
| `notes` | 複数の Credential を束ねる意味付けの単位 |
| `note_credentials` | Note と Credential の紐付け |
| `note_admins` | Note の管理者 |
| `note_templates` | ノート作成時のメモテンプレート（組織作成時に「標準テンプレート」を初期投入） |
| `risks` | 検知されたリスク情報 |
| `inbox_items` | Inbox アイテム |
| `policies` | ポリシールール |
| `audit_logs` | 操作・変更履歴 |
| `scan_logs` | スキャン実行ログ |

---

## テーブル定義

### organizations

```sql
CREATE TABLE organizations (
  id            TEXT PRIMARY KEY,          -- cuid2
  name          TEXT NOT NULL,
  domain        TEXT NOT NULL UNIQUE,      -- Google OAuth のドメイン (例: example.com)
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

### users

```sql
CREATE TABLE users (
  id              TEXT PRIMARY KEY,        -- cuid2
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  email           TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL,
  slack_user_id   TEXT,                    -- Slack との紐付け用（メール照合で設定）
  role            TEXT NOT NULL DEFAULT 'member', -- 'admin' | 'member'
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

### integrations

```sql
CREATE TABLE integrations (
  id              TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  type            TEXT NOT NULL,           -- 'github' | 'gcp' | 'aws'
  status          TEXT NOT NULL DEFAULT 'active', -- 'active' | 'error' | 'disconnected'
  display_name    TEXT NOT NULL,           -- 例: "my-org (GitHub)"
  config          JSONB NOT NULL,          -- 接続設定（暗号化して保存）
  -- GitHub: { installationId, orgName }
  -- Google Cloud: { projectId, serviceAccountEmail }
  -- AWS:    { roleArn, region }
  last_scanned_at TIMESTAMPTZ,
  error_count     INT NOT NULL DEFAULT 0,
  last_error      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

### identity_locations

NHI が「どこに」置かれているかを表す。

```sql
CREATE TABLE identity_locations (
  id              TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  integration_id  TEXT NOT NULL REFERENCES integrations(id),
  integration_type TEXT NOT NULL,          -- 'github' | 'gcp' | 'aws'
  location_type   TEXT NOT NULL,           -- 'github_actions_secret' | 'github_org_secret' | 'gcp_secret_manager' | 'gcp_sa_key' | 'aws_iam_key' | 'aws_secrets_manager'
  identifier      TEXT NOT NULL,           -- Secret 名、キー ID など
  path            TEXT NOT NULL,           -- 例: "org/repo-A/STRIPE_KEY", "my-project/db-password"
  raw_metadata    JSONB,                   -- スキャンで取得した生データ（更新日時等）
  setter_email    TEXT,                    -- 設置者のメールアドレス（特定できた場合）
  deleted_at      TIMESTAMPTZ,             -- soft delete
  first_detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (integration_id, location_type, identifier)
);
```

---

### identity_credentials

NHI が「何であるか」を表す。Enrichment によって人間が入力する情報。

```sql
CREATE TABLE identity_credentials (
  id               TEXT PRIMARY KEY,
  organization_id  TEXT NOT NULL REFERENCES organizations(id),
  service_name     TEXT NOT NULL,          -- 例: 'Stripe', 'AWS', 'Google Cloud', 'GitHub'
  key_type         TEXT NOT NULL,          -- 例: 'api_key', 'iam_access_key', 'sa_key', 'webhook_secret'
  purpose          TEXT,                   -- 用途・目的
  permissions      TEXT,                   -- 権限・スコープ説明
  sensitivity_level TEXT NOT NULL DEFAULT 'medium', -- 'critical' | 'high' | 'medium' | 'low'
  owner_user_id    TEXT REFERENCES users(id),
  owner_team_name  TEXT,                   -- Slack チャンネル名など
  identifier_hint  TEXT,                   -- キーの一部（ハッシュ、末尾4文字等）。値そのものは保存しない
  last_rotated_at  TIMESTAMPTZ,
  rotation_period_days INT,                -- ローテーション周期（日数）
  status           TEXT NOT NULL DEFAULT 'active', -- 'active' | 'inactive' | 'revoked'
  enriched_by      TEXT REFERENCES users(id), -- Enrichment 実施者
  enriched_at      TIMESTAMPTZ,
  enrichment_source TEXT,                  -- 'slack' | 'manual'
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

### nhi_links

Location と Credential を紐付けるリレーションテーブル。1つの Credential は複数の Location に設置される場合がある。

```sql
CREATE TABLE nhi_links (
  id           TEXT PRIMARY KEY,
  location_id  TEXT NOT NULL REFERENCES identity_locations(id),
  credential_id TEXT NOT NULL REFERENCES identity_credentials(id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (location_id, credential_id)
);
```

---

### notes

複数の Credential を業務的な意味の単位で束ねるノート。詳細は `docs/spec-note.md` を参照。
機密性・ローテーション周期はノートには持たせない（Credential 側で管理する）。

```sql
CREATE TABLE notes (
  id              TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  title           TEXT NOT NULL,          -- ノート名（例: "決済基盤"）
  description     TEXT,                   -- 一行要約
  body            TEXT,                   -- メモ書き本文（Markdown 想定）
  category        TEXT NOT NULL DEFAULT 'other', -- 'system' | 'project' | 'team' | 'audit' | 'other'
  owner_team_id   TEXT REFERENCES teams(id),
  status          TEXT NOT NULL DEFAULT 'active', -- 'active' | 'archived'
  created_by      TEXT REFERENCES users(id),
  updated_by      TEXT REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- タイトルの一意性は active なノート間でのみ担保する（アーカイブ後の同名再作成を許可）
CREATE UNIQUE INDEX notes_org_title_active_unique
  ON notes(organization_id, title) WHERE status = 'active';
```

---

### note_credentials / note_admins / note_templates

ノートのメンバー（Credential）・管理者・メモテンプレートを保持するテーブル。`note_id` は ON DELETE CASCADE。
「標準テンプレート」は組織作成時に初期データとして投入される（既存組織は 0014 マイグレーションで backfill）。

```sql
CREATE TABLE note_credentials (
  id            TEXT PRIMARY KEY,
  note_id       TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  credential_id TEXT NOT NULL REFERENCES identity_credentials(id),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (note_id, credential_id)
);

CREATE TABLE note_admins (
  id         TEXT PRIMARY KEY,
  note_id    TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (note_id, user_id)
);

CREATE TABLE note_templates (
  id              TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  name            TEXT NOT NULL,
  body            TEXT NOT NULL,
  created_by      TEXT REFERENCES users(id),
  updated_by      TEXT REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, name)
);
```

---

### risks

ポリシー評価によって検知されたリスク。

```sql
CREATE TABLE risks (
  id              TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  location_id     TEXT REFERENCES identity_locations(id),
  credential_id    TEXT REFERENCES identity_credentials(id),
  policy_id       TEXT NOT NULL REFERENCES policies(id),
  severity        TEXT NOT NULL,           -- 'critical' | 'high' | 'medium' | 'low'
  status          TEXT NOT NULL DEFAULT 'open', -- 'open' | 'resolved'
  detected_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at     TIMESTAMPTZ,
  resolved_by     TEXT REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (location_id, policy_id)          -- 同一 location + policy の重複リスクを防ぐ
);
```

---

### inbox_items

Inbox に表示されるアイテム。risks・unlinked NHI・ローテーション等に対応する。

```sql
CREATE TABLE inbox_items (
  id              TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  type            TEXT NOT NULL,           -- 'unlinked' | 'risk' | 'rotation_due' | 'audit'
  status          TEXT NOT NULL DEFAULT 'open', -- 'open' | 'in_progress' | 'resolved' | 'snoozed' | 'dismissed'
  severity        TEXT NOT NULL DEFAULT 'low', -- 'critical' | 'high' | 'medium' | 'low'
  title           TEXT NOT NULL,
  description     TEXT,
  location_id     TEXT REFERENCES identity_locations(id),
  credential_id    TEXT REFERENCES identity_credentials(id),
  risk_id         TEXT REFERENCES risks(id),
  snoozed_until   TIMESTAMPTZ,
  resolved_at     TIMESTAMPTZ,
  resolved_by     TEXT REFERENCES users(id),
  slack_dm_sent_at TIMESTAMPTZ,           -- JIT Enrichment DM 送信日時
  slack_dm_target_user_id TEXT,           -- DM 送信先 Slack User ID
  slack_dm_forwarded_count INT NOT NULL DEFAULT 0,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

### policies

ガバナンスポリシールール。

```sql
CREATE TABLE policies (
  id              TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  name            TEXT NOT NULL,
  description     TEXT,
  type            TEXT NOT NULL,           -- 'baseline' | 'custom'
  enabled         BOOLEAN NOT NULL DEFAULT TRUE,
  severity        TEXT NOT NULL,           -- 'critical' | 'high' | 'medium' | 'low'
  condition       JSONB NOT NULL,
  -- {
  --   "field": "permission",
  --   "operator": "contains",
  --   "value": "roles/owner"
  -- }
  created_by      TEXT REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

### audit_logs

すべての変更操作を記録する。

```sql
CREATE TABLE audit_logs (
  id              TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  actor_type      TEXT NOT NULL,           -- 'user' | 'system' | 'slack_user'
  actor_id        TEXT,                    -- user_id または slack_user_id
  action          TEXT NOT NULL,           -- 例: 'enrichment.completed', 'risk.resolved', 'policy.created'
  resource_type   TEXT NOT NULL,           -- 'nhi' | 'inbox_item' | 'policy' | 'integration'
  resource_id     TEXT NOT NULL,
  before          JSONB,                   -- 変更前の状態
  after           JSONB,                   -- 変更後の状態
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

### scan_logs

スキャン実行の記録。

```sql
CREATE TABLE scan_logs (
  id              TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  integration_id  TEXT REFERENCES integrations(id),
  status          TEXT NOT NULL,           -- 'success' | 'partial' | 'failed'
  locations_found INT NOT NULL DEFAULT 0,
  locations_new   INT NOT NULL DEFAULT 0,
  locations_updated INT NOT NULL DEFAULT 0,
  locations_deleted INT NOT NULL DEFAULT 0,
  error_message   TEXT,
  started_at      TIMESTAMPTZ NOT NULL,
  finished_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

## インデックス設計

```sql
-- よく使うフィルタ・JOIN に対するインデックス
CREATE INDEX idx_identity_locations_org ON identity_locations(organization_id);
CREATE INDEX idx_identity_locations_integration ON identity_locations(integration_id);
CREATE INDEX idx_identity_locations_deleted ON identity_locations(deleted_at) WHERE deleted_at IS NULL;

CREATE INDEX idx_nhi_links_location ON nhi_links(location_id);
CREATE INDEX idx_nhi_links_credential ON nhi_links(credential_id);

CREATE INDEX idx_notes_org ON notes(organization_id);
CREATE INDEX idx_notes_org_status ON notes(organization_id, status);
CREATE INDEX idx_notes_owner_team ON notes(owner_team_id);

CREATE INDEX idx_note_credentials_note ON note_credentials(note_id);
CREATE INDEX idx_note_credentials_credential ON note_credentials(credential_id);
CREATE INDEX idx_note_admins_note ON note_admins(note_id);
CREATE INDEX idx_note_admins_user ON note_admins(user_id);
CREATE INDEX idx_note_templates_org ON note_templates(organization_id);

CREATE INDEX idx_inbox_items_org_status ON inbox_items(organization_id, status);
CREATE INDEX idx_inbox_items_snoozed ON inbox_items(snoozed_until) WHERE status = 'snoozed';

CREATE INDEX idx_risks_org_status ON risks(organization_id, status);

CREATE INDEX idx_audit_logs_resource ON audit_logs(resource_type, resource_id);
CREATE INDEX idx_audit_logs_org ON audit_logs(organization_id, created_at DESC);
```
