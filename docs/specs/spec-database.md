# データベーススキーマ詳細仕様

ORM: Drizzle ORM / DB: PostgreSQL 16
スキーマ定義は `packages/db/src/schema/` に配置し、全サービスから共通利用する。

このドキュメントの DDL は論理的な表現であり、正本は `packages/db/src/schema/` の Drizzle 定義。
文字列カラムは実際には `varchar(N)` で上限を持つ（`.claude/rules/database-column-limits.md`）。

---

## テーブル一覧

| テーブル名 | 概要 |
| --- | --- |
| `organizations` | テナント（組織）情報 |
| `organization_allowed_domains` | 招待なしで組織に入れるメールアドレスのドメイン |
| `organization_invitations` | まだログインしていない人への招待 |
| `users` | ユーザー情報 |
| `integrations` | 外部サービスとの接続設定 |
| `identity_locations` | NHI の所在（サービス / タイプの FK 化は `docs/specs/spec-location-service-type.md` 参照） |
| `service_presets` / `services` | Credential / Location 共通のサービス定義（プリセット + 組織別）。詳細は `docs/specs/spec-unified-service.md` |
| `credential_key_type_presets` / `credential_key_types` | サービス配下のキータイプ（プリセット + 組織カスタム）。詳細は `docs/specs/spec-unified-service.md` |
| `location_type_presets` / `location_types` | サービス配下のロケーションタイプ（プリセット + 組織カスタム）。詳細は `docs/specs/spec-unified-service.md` |
| `identity_credentials` | NHI の実態 |
| `nhi_links` | Location と Credential の紐付け |
| `notes` | 複数の Credential を束ねる意味付けの単位 |
| `note_credentials` | Note と Credential の紐付け |
| `note_admins` | Note の管理者 |
| `note_templates` | ノート作成時のメモテンプレート（組織作成時に「標準テンプレート」を初期投入） |
| `teams` / `team_members` | チームとメンバー |
| `team_slack_channels` | チームの通知チャンネル（`docs/specs/spec-slack-app.md` §7） |
| `credential_admins` / `location_admins` | Credential / Location の管理者。`location_admins.source` は、人が追加したもの（`manual`）と接続先のラベルから設定したもの（`label`）を区別する（[ADR 031](../adr/031-owners-from-labels.md)） |
| `gcp_tenant_service_accounts` | キーレス連携（Google Cloud・Anthropic）でテナントに払い出したサービスアカウント（`docs/specs/spec-gcp-keyless.md`・`docs/specs/spec-anthropic-keyless.md`） |
| `onepassword_sync_targets` | 1Password の同期対象と承認状態（`docs/specs/spec-integration-1password.md`） |
| `input_requests` | 未紐付けの Location の情報を、Slack で誰に依頼しているか（`docs/specs/spec-slack-app.md` §3） |
| `issue_links` | 要対応の対象と外部の Issue の紐付け（`docs/specs/spec-issue-tracker.md`） |
| `issue_rules` | 作成する Issue の設定。オーナーチームごとに持つ（`docs/specs/spec-issue-tracker.md`） |
| `leak_findings` | 漏洩したキーが見つかった場所（`docs/specs/spec-leak-matching.md`） |
| `leak_dismissals` | 漏洩したキーを「対応不要」にした記録（同上） |
| `api_tokens` | CLI などが使う API トークン（`docs/specs/spec-cli.md`） |
| `cli_auth_codes` | CLI のブラウザログインで使う一度きりのコード |
| `audit_logs` | 操作・変更履歴 |
| `scan_logs` | スキャン実行ログ |
| `scan_log_entries` | スキャン実行中の警告・エラーの明細（`docs/specs/spec-scan-logs.md`） |

`policies` / `risks` / `inbox_items` はマイグレーション 0005 で削除した。Inbox のタスクは保存せず導出する（[ADR 014](../adr/014-retire-risk-engine.md)）。

---

## テーブル定義

### organizations

```sql
CREATE TABLE organizations (
  id            TEXT PRIMARY KEY,          -- cuid2
  name          TEXT NOT NULL,
  slack_notification_channel_id TEXT,      -- 期限と漏洩の通知を送る Slack チャンネルの ID。NULL は通知しない
  deadline_dm_enabled BOOLEAN NOT NULL DEFAULT false, -- 期限と漏洩の通知を、Credential の管理者に DM でも送るか
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

旧バージョンが使っていた `domain` 列は、NULL を許可して残してある。デプロイ中に旧バージョンが参照するためで、後のリリースで削除する。

---

### organization_allowed_domains

```sql
CREATE TABLE organization_allowed_domains (
  id              TEXT PRIMARY KEY,        -- cuid2
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  domain          TEXT NOT NULL UNIQUE,    -- 小文字。1 つのドメインは 1 つの組織だけが登録できる
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

### organization_invitations

```sql
CREATE TABLE organization_invitations (
  id              TEXT PRIMARY KEY,        -- cuid2
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  email           TEXT NOT NULL UNIQUE,    -- 小文字。1 つのメールアドレスは 1 つの組織だけが招待できる
  role            TEXT NOT NULL,           -- 参加したときのロール
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

本人がログインしてユーザーができると、行を消す。招待・取り消し・参加は監査ログ（`user.invite` / `user.invitation_cancel` / `user.join`）に残る。

---

### users

```sql
CREATE TABLE users (
  id              TEXT PRIMARY KEY,        -- cuid2
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  email           TEXT NOT NULL,           -- 在籍中（removed_at IS NULL）の人の間で一意
  name            TEXT NOT NULL,
  slack_user_id   TEXT,                    -- 使っていない。Slack のユーザーとは毎回メールアドレスで照合する（ADR 035）
  role            TEXT NOT NULL DEFAULT 'member', -- 'admin' | 'member'
  removed_at      TIMESTAMPTZ,             -- 組織から外した日時。操作の履歴に名前を残すため、行は消さない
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
  type            TEXT NOT NULL,           -- 'github' | 'gcp' | 'aws' | 'cloudflare' | 'onepassword' | 'anthropic' | 'github_issues'（スキャンしない）
  status          TEXT NOT NULL DEFAULT 'active', -- 'active' | 'error' | 'disconnected'
  display_name    TEXT NOT NULL,           -- 例: "my-org (GitHub)"
  config          JSONB NOT NULL,          -- 接続設定（暗号化して保存）
  -- GitHub: { installationId, orgName }
  -- Google Cloud: { projectId, serviceAccountEmail }
  -- AWS:    { roleArn, regions: リージョンの配列か 'all' }（以前の接続は regions の代わりに region）
  -- GitHub Issues: { appId, installationId, issueRepository }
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

サービス / タイプは `services` / `location_types` への FK で持つ（`docs/specs/spec-location-service-type.md`）。

```sql
CREATE TABLE identity_locations (
  id              TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  -- 手動 Location はインテグレーションに紐づかないため NULL（Manual インテグレーションは廃止）
  integration_id  TEXT REFERENCES integrations(id),
  -- この認証情報を預かっているインテグレーション（システム管理の行だけ）
  replaces_credential_id TEXT UNIQUE REFERENCES identity_credentials(id) ON DELETE SET NULL, -- 入れ替え元（前に使っていたキー）。書き手は人だけ（ADR 034）
  managed_integration_id TEXT UNIQUE REFERENCES integrations(id),
  service_id      TEXT NOT NULL REFERENCES services(id),
  type_id         TEXT NOT NULL REFERENCES location_types(id),
  name            VARCHAR(200),            -- 人が付ける任意の表示名。NULL なら画面では identifier を出す。スキャナが書き込むのは 1Password だけ（人が付けた名前は上書きしない）
  identifier      TEXT NOT NULL,           -- Secret 名、キー ID など
  path            TEXT NOT NULL,           -- 例: "my-org/api-server", "my-project/db-password"
  config_url      TEXT,                    -- 実態（外部サービス側の設定ページ）の URL。スキャナがタイプと path から組み立てる
  raw_metadata    JSONB,                   -- スキャンで取得した生データ（更新日時等）
  setter_email    TEXT,                    -- 設置者のメールアドレス（特定できた場合）
  owner_team_id   TEXT REFERENCES teams(id), -- 接続先のラベルから決めたオーナーチーム。書き手はスキャナのみ
  note            TEXT,                    -- 補足メモ（手動 Location のみ編集可能）
  archived_at     TIMESTAMPTZ,             -- アーカイブ日時。NULL なら稼働中
  archived_reason TEXT,                    -- スキャナがアーカイブした理由。'api_disabled' のみ。通常の消失・手動は NULL
  first_detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- スキャナ由来（integration_id あり）の一意性
  UNIQUE (integration_id, type_id, identifier)
);

-- 手動 Location（integration_id なし）の一意性はサービス単位で担保する。
-- アーカイブ済みの行は UI に表示されずユーザーが解消できないため対象外
CREATE UNIQUE INDEX identity_locations_manual_service_identifier_unique
  ON identity_locations(organization_id, service_id, identifier)
  WHERE integration_id IS NULL AND archived_at IS NULL AND managed_integration_id IS NULL;
```

`config_url` はロケーションタイプと `path` から導出できる値のため、スキャナが INSERT / UPDATE の
双方で書き込む（未設定レコードは次回スキャンで埋まる）。組み立てに対応していないタイプと
手動 Location は NULL。

---

### identity_credentials

NHI が「何であるか」を表す。Enrichment によって人間が入力する情報。

サービス / キータイプは `services` / `credential_key_types` への FK で持つ（`docs/specs/spec-unified-service.md`）。

```sql
CREATE TABLE identity_credentials (
  id               TEXT PRIMARY KEY,
  organization_id  TEXT NOT NULL REFERENCES organizations(id),
  service_id       TEXT NOT NULL REFERENCES services(id),
  key_type_id      TEXT NOT NULL REFERENCES credential_key_types(id),
  name             VARCHAR(200),           -- 一覧で見分けるための任意の表示名。人間が編集（member も可・監査ログに記録）。
                                           -- 自動同期（スキャナ・インテグレーション）で作成された行は作成時のみ自動生成し、以後は上書きしない
  purpose          TEXT,                   -- 用途・目的
  permissions      JSONB,                  -- 権限・スコープ（スキャナ由来 / 手動入力）
  sensitivity_level TEXT NOT NULL DEFAULT 'medium', -- 'critical' | 'high' | 'medium' | 'low'
  owner_user_id    TEXT REFERENCES users(id),
  owner_team_id    TEXT REFERENCES teams(id),
  identifier_hint  TEXT,                   -- キーの一部（末尾4文字、公開 ID 等）。値そのものは保存しない
  config_url       TEXT,                   -- 実態（外部サービス側の設定ページ）の URL
  last_rotated_at  TIMESTAMPTZ,
  last_used_at     TIMESTAMPTZ,            -- 最終使用日時。スキャナが取得できた場合のみ（手動入力では NULL）
  rotation_period_days INT,                -- ローテーション周期（日数）
  status           TEXT NOT NULL DEFAULT 'active', -- 'active' | 'archived'
  -- 発行元での状態。書き手はスキャナだけ（docs/specs/spec-inventory-lifecycle.md）
  source_integration_id TEXT REFERENCES integrations(id), -- この行を同期しているインテグレーション
  issuer_status    TEXT,                   -- 発行元が返した状態そのまま
  issuer_credential_id TEXT,               -- 発行元でのキー ID
  issuer_scope     TEXT,                   -- 発行元の一覧を取得する単位（Google Cloud のプロジェクト ID など）
  issuer_expires_at TIMESTAMPTZ,           -- 発行元が決めた有効期限（期限なし・取得できない連携では NULL）
  issuer_missing_since TIMESTAMPTZ,        -- 発行元の一覧から消えた最初の時刻
  issuer_synced_at TIMESTAMPTZ,
  -- 廃止予定の宣言。書き手は人だけ
  planned_action   TEXT,                   -- 'revoke'
  planned_action_note TEXT,
  managed_integration_id TEXT UNIQUE REFERENCES integrations(id), -- 預かっている認証情報を表すシステム管理の行
  enriched_by      TEXT REFERENCES users(id), -- Enrichment 実施者
  enriched_at      TIMESTAMPTZ,
  enrichment_source TEXT,                  -- 'slack' | 'web' | 'scanner'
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

複数の Credential を業務的な意味の単位で束ねるノート。詳細は `docs/specs/spec-note.md` を参照。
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

### api_tokens

CLI 等が `Authorization: Bearer seiton_pat_...` で送る API トークンと、CLI のブラウザログイン（1 件 = 1 行。`spec-cli.md` §5.6）。値は保存せず、SHA-256 ハッシュと末尾 4 文字だけを持つ。失効しても行は残す（監査ログの `api_token_id` からトークン名を引くため）。

```sql
CREATE TABLE api_tokens (
  id              VARCHAR(36) PRIMARY KEY,
  organization_id VARCHAR(36) NOT NULL REFERENCES organizations(id),
  user_id         VARCHAR(36) NOT NULL REFERENCES users(id),  -- 発行者。トークンはこのユーザーとして動作する
  name            VARCHAR(100) NOT NULL,
  token_hash      VARCHAR(64) NOT NULL,        -- SHA-256 hex（unique）
  identifier_hint VARCHAR(50) NOT NULL,        -- 末尾 4 文字
  scope           VARCHAR(50) NOT NULL,        -- 'read' | 'write' | 'leak_import'
  expires_at      TIMESTAMPTZ NOT NULL,
  last_used_at    TIMESTAMPTZ,                 -- 5 分間隔で間引いて更新
  revoked_at      TIMESTAMPTZ,
  revoked_reason  VARCHAR(50),                 -- 自動で失効した理由（'refresh_token_reuse'）
  -- 以下は CLI のログインだけが持つ（API トークンでは NULL）
  access_expires_at            TIMESTAMPTZ,    -- アクセストークンの期限（1 時間）
  max_expires_at               TIMESTAMPTZ,    -- 使い続けても切れる日時。expires_at はここまで延びる
  refresh_family_hash          VARCHAR(64),    -- リフレッシュトークンの変わらない部分（unique）
  refresh_secret_hash          VARCHAR(64),    -- 更新のたびに変わる部分
  previous_refresh_secret_hash VARCHAR(64),    -- 1 つ前の値。更新の直後のやり直しだけに使う
  refresh_salt                 VARCHAR(43),    -- 1 つ前の値から今の値を導き直すための乱数。今の値が使われたら NULL
  refresh_attempt_hash         VARCHAR(64),    -- 最後の更新で CLI が送った試行 ID。やり直しと使い回しを見分ける
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX api_tokens_token_hash_unique ON api_tokens(token_hash);
CREATE UNIQUE INDEX api_tokens_refresh_family_hash_unique ON api_tokens(refresh_family_hash);
CREATE INDEX idx_api_tokens_org_user ON api_tokens(organization_id, user_id);
```

---

### cli_auth_codes

CLI のブラウザログインで、承認画面から CLI に渡す一度きりのコード（有効期限 10 分）。コードはハッシュのみ保存し、API トークンは交換時に作成する。期限切れの行は、同じユーザーが次に承認したときに削除する。

```sql
CREATE TABLE cli_auth_codes (
  id                    VARCHAR(36) PRIMARY KEY,
  organization_id       VARCHAR(36) NOT NULL REFERENCES organizations(id),
  user_id               VARCHAR(36) NOT NULL REFERENCES users(id),
  code_hash             VARCHAR(64) NOT NULL,   -- SHA-256 hex（unique）
  code_challenge        VARCHAR(43) NOT NULL,   -- PKCE（S256）
  token_name            VARCHAR(100) NOT NULL,  -- 以下 3 つは承認されたトークンの内容
  token_scope           VARCHAR(50) NOT NULL,
  token_expires_in_days INTEGER NOT NULL,
  expires_at            TIMESTAMPTZ NOT NULL,
  consumed_at           TIMESTAMPTZ,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX cli_auth_codes_code_hash_unique ON cli_auth_codes(code_hash);
CREATE INDEX idx_cli_auth_codes_org_user ON cli_auth_codes(organization_id, user_id);
```

---

### audit_logs

すべての変更操作を記録する。

```sql
CREATE TABLE audit_logs (
  id              TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  actor_type      TEXT NOT NULL,           -- 'user' | 'api_token' | 'system' | 'slack_user'
  actor_id        TEXT,                    -- 操作したユーザーの user_id（api_token 経由でもユーザー ID）
  api_token_id    TEXT,                    -- actor_type = 'api_token' のときの API トークン ID（FK なし。トークン削除後も履歴を残す）
  action          TEXT NOT NULL,           -- 例: 'enrichment.create', 'location.update', 'api_token.create'
  resource_type   TEXT NOT NULL,           -- 'integration' | 'note' | 'service' など（packages/db/src/audit-log-constants.ts）
  resource_id     TEXT NOT NULL,
  before          JSONB,                   -- 変更前の状態
  after           JSONB,                   -- 変更後の状態
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

### scan_logs

スキャン実行の記録。閲覧機能・ステータス遷移・保持期間（90 日）は `docs/specs/spec-scan-logs.md` を参照。

```sql
CREATE TABLE scan_logs (
  id              TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  integration_id  TEXT REFERENCES integrations(id),
  status          TEXT NOT NULL,           -- 'running' | 'success' | 'partial' | 'failed' | 'interrupted'
  trigger         TEXT,                    -- 'manual' | 'scheduled'（NULL = 記録開始前の旧データ）
  triggered_by    TEXT REFERENCES users(id), -- 手動実行したユーザー。scheduled は NULL
  locations_found INT NOT NULL DEFAULT 0,
  locations_new   INT NOT NULL DEFAULT 0,
  locations_updated INT NOT NULL DEFAULT 0,
  locations_deleted INT NOT NULL DEFAULT 0,
  summary         JSONB,                   -- リソース種別ごとの内訳（ScanSummaryItem[]。NULL = 旧データ）
  error_message   TEXT,
  started_at      TIMESTAMPTZ NOT NULL,
  finished_at     TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 履歴一覧（キーセットページネーション）用
CREATE INDEX idx_scan_logs_org_integration_started
  ON scan_logs (organization_id, integration_id, started_at DESC, id DESC);
```

---

### scan_log_entries

スキャン 1 回の中で起きた警告・エラー・主要イベントの明細。console にしか出ていなかった部分失敗の内訳の永続化先（`docs/specs/spec-scan-logs.md`）。

```sql
CREATE TABLE scan_log_entries (
  id              TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  scan_log_id     TEXT NOT NULL REFERENCES scan_logs(id) ON DELETE CASCADE,
  sequence        INT  NOT NULL,           -- スキャン内の発生順
  level           TEXT NOT NULL,           -- 'info' | 'warn' | 'error'
  message         VARCHAR(2000) NOT NULL,  -- 秘密情報（キー本体等）を含めない
  context         JSONB,                   -- 構造化情報（projectId / repo / api 等）
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_scan_log_entries_log ON scan_log_entries (scan_log_id, sequence);
```

---

### leak_findings

シークレットスキャナが見つけた、漏洩したキーの場所。値は持たない。列の意味は `docs/specs/spec-leak-matching.md` §3 を参照。

```sql
CREATE TABLE leak_findings (
  id                varchar(36) PRIMARY KEY,
  organization_id   varchar(36) NOT NULL REFERENCES organizations(id),
  key_kind          varchar(50) NOT NULL,
  identifier        varchar(50) NOT NULL,
  repository        varchar(200) NOT NULL,
  repository_host   varchar(253) NOT NULL DEFAULT '',   -- github.com など。分からなければ空文字
  path              varchar(2048) NOT NULL,
  path_hash         varchar(64) NOT NULL,   -- path の SHA-256
  line              integer NOT NULL,
  commit_sha        varchar(64) NOT NULL,
  source            varchar(50) NOT NULL,
  first_detected_at timestamptz NOT NULL,
  last_detected_at  timestamptz NOT NULL,
  notified_at       timestamptz   -- Slack に知らせた日時
);

CREATE UNIQUE INDEX leak_findings_place_unique
  ON leak_findings(organization_id, identifier, repository_host, repository, path_hash);
```

---

### leak_dismissals

漏洩したキーを「対応不要」にした記録。取り消すと行を消す。

```sql
CREATE TABLE leak_dismissals (
  id              varchar(36) PRIMARY KEY,
  organization_id varchar(36) NOT NULL REFERENCES organizations(id),
  identifier      varchar(50) NOT NULL,   -- leak_findings.identifier
  reason          varchar(50) NOT NULL,   -- 'test' | 'revoked' | 'accepted'
  note            varchar(500),
  dismissed_by    varchar(36) NOT NULL REFERENCES users(id),
  dismissed_at    timestamptz NOT NULL,
  covered_until   timestamptz NOT NULL    -- これより後に見つかった場所は、対応不要に含めない
);

CREATE UNIQUE INDEX leak_dismissals_key_unique
  ON leak_dismissals(organization_id, identifier);
```

---

### issue_links

要対応の対象（Credential / Location）と外部の Issue の紐付け。列の意味は `docs/specs/spec-issue-tracker.md` §4 を参照。

```sql
CREATE TABLE issue_links (
  id                  VARCHAR(36) PRIMARY KEY,
  organization_id     VARCHAR(36) NOT NULL REFERENCES organizations(id),
  integration_id      VARCHAR(36) NOT NULL REFERENCES integrations(id) ON DELETE CASCADE,
  subject_type        VARCHAR(50) NOT NULL,   -- 'credential' | 'location'
  credential_id       VARCHAR(36) REFERENCES identity_credentials(id) ON DELETE SET NULL,
  location_id         VARCHAR(36) REFERENCES identity_locations(id) ON DELETE SET NULL,
  status              VARCHAR(50) NOT NULL,   -- 'creating' | 'open' | 'closed' | 'unavailable'
  external_container  VARCHAR(200) NOT NULL,  -- 作成したリポジトリ（owner/repo）
  external_id         VARCHAR(100),           -- Issue の番号
  external_node_id    VARCHAR(100),
  external_url        VARCHAR(2048),
  external_assignee   VARCHAR(100),
  external_updated_at TIMESTAMPTZ,
  ended_at            TIMESTAMPTZ,            -- NULL = 同期中
  end_reason          VARCHAR(50),            -- 'resolved' | 'subject_deleted' | 'disconnected' | 'unlinked'
  last_synced_at      TIMESTAMPTZ,
  last_error          VARCHAR(2000),
  created_by          VARCHAR(36) NOT NULL REFERENCES users(id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

### issue_rules

作成する Issue の設定。列の意味は `docs/specs/spec-issue-tracker.md` §4 を参照。

```sql
CREATE TABLE issue_rules (
  id               VARCHAR(36) PRIMARY KEY,
  organization_id  VARCHAR(36) NOT NULL REFERENCES organizations(id),
  integration_type VARCHAR(50) NOT NULL,
  owner_team_id    VARCHAR(36) REFERENCES teams(id) ON DELETE CASCADE,  -- NULL = オーナーチームの設定がないとき
  labels           VARCHAR(255)[] NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

---

### input_requests

未紐付けの Location の情報を、Slack の DM で誰に依頼しているか。Location ごとに今の依頼だけを持つ。状態の意味は `docs/specs/spec-slack-app.md` §3.2 を参照。

```sql
CREATE TABLE input_requests (
  location_id     VARCHAR(36) PRIMARY KEY REFERENCES identity_locations(id) ON DELETE CASCADE,
  organization_id VARCHAR(36) NOT NULL REFERENCES organizations(id),
  requested_by    VARCHAR(36) NOT NULL REFERENCES users(id),  -- 最初に依頼した人
  requested_to    VARCHAR(36) NOT NULL REFERENCES users(id),  -- 今の宛先
  status          VARCHAR(50) NOT NULL,                       -- 'waiting' | 'declined'
  requested_at    TIMESTAMPTZ NOT NULL
);

CREATE INDEX idx_input_requests_organization ON input_requests(organization_id);
```

---

## インデックス設計

```sql
-- よく使うフィルタ・JOIN に対するインデックス
CREATE INDEX idx_identity_locations_org ON identity_locations(organization_id);
CREATE INDEX idx_identity_locations_integration ON identity_locations(integration_id);
CREATE INDEX idx_identity_locations_service ON identity_locations(service_id);
CREATE INDEX idx_identity_locations_type ON identity_locations(type_id);
CREATE INDEX idx_identity_locations_deleted ON identity_locations(deleted_at);

CREATE INDEX idx_identity_credentials_service ON identity_credentials(service_id);
CREATE INDEX idx_identity_credentials_key_type ON identity_credentials(key_type_id);

-- 1 つの対象に、同期中の Issue は 1 件まで
CREATE UNIQUE INDEX issue_links_active_credential_unique ON issue_links(credential_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX issue_links_active_location_unique ON issue_links(location_id) WHERE ended_at IS NULL;
CREATE INDEX idx_issue_links_organization ON issue_links(organization_id);
CREATE INDEX idx_issue_links_integration ON issue_links(integration_id);
CREATE UNIQUE INDEX issue_rules_team_unique ON issue_rules(organization_id, integration_type, owner_team_id);
CREATE UNIQUE INDEX issue_rules_default_unique ON issue_rules(organization_id, integration_type) WHERE owner_team_id IS NULL;
CREATE INDEX idx_issue_rules_owner_team ON issue_rules(owner_team_id);
-- Issue 用の接続は 1 組織に 1 つ
CREATE UNIQUE INDEX integrations_active_github_issues_unique ON integrations(organization_id)
  WHERE type = 'github_issues' AND status <> 'disconnected';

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



CREATE INDEX idx_audit_logs_resource ON audit_logs(resource_type, resource_id);
CREATE INDEX idx_audit_logs_org ON audit_logs(organization_id, created_at DESC);
```
