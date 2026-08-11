# 仕様書: ノート（Note）による Credential / Location の束ね管理

> ステータス: Draft
> 最終更新: 2026-08-11

## 1. 背景と目的

### 現状の問題

現在の seiton は NHI を **Location（所在）** と **Credential（実態）** の 2 層で管理し、メタデータ（用途・機密性・管理チーム・管理者・ローテーション周期）は Credential または Location の**単体**に付与する設計になっている。

しかし実運用では、以下のように**複数の Credential / Location をひとまとまりとして意味付けしたい**ケースが多い。

- 「決済基盤」という 1 つのシステムが、Stripe API Key・Webhook Secret・AWS IAM Key の 3 つの Credential と、それらが設置された 8 箇所の Location を持つ
- 「退職者 X の引き継ぎ対象」として、部署横断で 20 件の Credential をまとめて棚卸ししたい
- 「PCI DSS 監査対象」としてマークした Credential 群に、共通の運用ルール（四半期ローテーション・監査担当者）を課したい

この単位が存在しないため、現状では次の問題が起きる。

- **同じメタデータを N 件に重複入力する必要がある** — 管理チームや機密性を Credential 1 件ずつ設定する手間がかかり、更新漏れで値が食い違う
- **「なぜこのキーが存在するのか」という文脈が残らない** — 個々の `purpose` は書けても、システム全体としての説明・運用手順・関連ドキュメントへのリンクを置く場所がない
- **横断的な棚卸しの単位がない** — Inventory は Location / Credential の平坦な一覧のみで、業務的なまとまりで絞り込めない
- **責任者が個別に散る** — `credential_admins` / `location_admins` は個別リソースに紐づくため、「このシステムの責任者」を一箇所で管理できない

### 目的

- **ノート（Note）** という第 3 のエンティティを導入し、複数の Credential / Location を業務的な意味の単位で束ねられるようにする
- ノート自体にメモ書き・管理者・管理チーム・機密性などのメタデータを持たせ、**グループとしての管理情報を一箇所で設定・更新できる**ようにする
- ノートのメタデータを配下リソースの**実効値（effective value）**としてフォールバック適用し、リスク評価・Slack 通知が「グループの設定」を尊重するようにする

### 非目標（このフェーズでは扱わない）

- ノートの階層構造（親子ノート・入れ子）
- ノート単位の独自リスクポリシー定義（ポリシーエンジンの拡張）
- ノートへのアクセス制御（特定ノートを特定ユーザーのみ閲覧可にする等の ACL）

---

## 2. 概要

```
                    ┌─────────────────────────────────┐
                    │            Note                 │
                    │  「決済基盤」                    │
                    │  ─────────────────────          │
                    │  メモ書き / 管理チーム            │
                    │  管理者 / 機密性 / ローテ周期      │
                    │  参考リンク                      │
                    └─────────────────────────────────┘
                       │ N:N              │ N:N
          ┌────────────┘                  └────────────┐
          ▼                                            ▼
┌──────────────────────┐                 ┌──────────────────────┐
│ Identity Credentials │                 │ Identity Locations   │
│ ・Stripe API Key      │  ← nhi_links →  │ ・repo-A/STRIPE_KEY  │
│ ・Stripe Webhook Sec. │                 │ ・repo-B/STRIPE_KEY  │
│ ・AWS IAM Key         │                 │ ・prj-x/db-password  │
└──────────────────────┘                 └──────────────────────┘
```

- ノートは Credential とも Location とも **N:N** で紐付く（1 つの Credential が複数ノートに属してよい）
- ノートは `nhi_links`（Location ⇔ Credential の紐付け）とは**独立**した概念である
  - `nhi_links` は「この Location にはこの Credential が置かれている」という**物理的な事実**
  - ノートは「これらは同じ目的のためにある」という**人間による意味付け**
- Location を直接ノートに入れられるようにすることで、**Credential が未登録（未紐付け）の Location も先にグルーピングできる**

### 用語定義

| 用語 | 説明 |
|---|---|
| **ノート (Note)** | 複数の Credential / Location を業務的な意味の単位で束ねるエンティティ |
| **メンバー (Member)** | ノートに紐付けられた Credential および Location の総称 |
| **ノート管理者 (Note Admin)** | ノートに対して責任を持つユーザー。`note_admins` で管理 |
| **実効値 (Effective Value)** | Credential / Location 自身の値と、所属ノートの値から解決された最終的なメタデータ値（§5 参照） |
| **アーカイブ (Archive)** | ノートを `status = 'archived'` にすること。一覧の既定表示から外れ、実効値の解決対象からも除外される |

### 既存の `note` カラムとの用語衝突について

`identity_locations` には既に `note`（varchar 5000）という**個別 Location のメモ欄**が存在する。本仕様のノート（Note）エンティティとは別物である。

混同を避けるため、本仕様では以下の命名規則を用いる。

- ノートエンティティのメモ本文カラム名は `note` ではなく **`body`** とする
- ドキュメント上、`identity_locations.note` は「Location のメモ」、Note エンティティは「ノート」と表記して区別する

`identity_locations.note` → `memo` へのリネームは影響範囲（API リクエストボディのフィールド名を含む）が本仕様の外に及ぶため、§11 の未決事項として扱う。

---

## 3. データモデル

### 3.1 新規テーブル

#### `notes`

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `id` | varchar(36) | PK | CUID2 |
| `organization_id` | varchar(36) | NOT NULL, FK → organizations | テナント |
| `title` | varchar(200) | NOT NULL | ノート名（例: "決済基盤"） |
| `description` | varchar(500) | NULL | 一行要約。一覧のサブテキストに表示 |
| `body` | varchar(5000) | NULL | メモ書き本文（Markdown 想定・プレーンテキストとして保存） |
| `category` | varchar(50) | NOT NULL, DEFAULT `'other'` | `'system'` / `'project'` / `'team'` / `'audit'` / `'other'` |
| `sensitivity_level` | varchar(50) | NULL | `'critical'` / `'high'` / `'medium'` / `'low'`。NULL = 未設定 |
| `owner_team_id` | varchar(36) | NULL, FK → teams | 管理チーム |
| `rotation_period_days` | integer | NULL | グループとして推奨するローテーション周期（日） |
| `reference_url` | varchar(2048) | NULL | 設計ドキュメント・Runbook 等への外部リンク |
| `status` | varchar(50) | NOT NULL, DEFAULT `'active'` | `'active'` / `'archived'` |
| `created_by` | varchar(36) | NULL, FK → users | 作成者 |
| `updated_by` | varchar(36) | NULL, FK → users | 最終更新者 |
| `created_at` | timestamptz | NOT NULL, DEFAULT now() | |
| `updated_at` | timestamptz | NOT NULL, DEFAULT now() | |

- **UNIQUE**: `(organization_id, title)` — 同一組織内での同名ノートを禁止（`teams` / `credential_services` と同じ方針）
- **INDEX**: `(organization_id)`, `(organization_id, status)`, `(owner_team_id)`

> カラム長は `.claude/rules/database-column-limits.md` のガイドラインに準拠（タイトル 200 / 短い説明 500 / 自由記述 5000 / URL 2048 / 列挙値 50）。`body` のみ自由記述枠として 5000 を採用する。

#### `note_credentials`（ノート ⇔ Credential）

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `id` | varchar(36) | PK | CUID2 |
| `note_id` | varchar(36) | NOT NULL, FK → notes (ON DELETE CASCADE) | |
| `credential_id` | varchar(36) | NOT NULL, FK → identity_credentials | |
| `created_at` | timestamptz | NOT NULL, DEFAULT now() | |

- **UNIQUE**: `(note_id, credential_id)`
- **INDEX**: `(note_id)`, `(credential_id)`

#### `note_locations`（ノート ⇔ Location）

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `id` | varchar(36) | PK | CUID2 |
| `note_id` | varchar(36) | NOT NULL, FK → notes (ON DELETE CASCADE) | |
| `location_id` | varchar(36) | NOT NULL, FK → identity_locations | |
| `created_at` | timestamptz | NOT NULL, DEFAULT now() | |

- **UNIQUE**: `(note_id, location_id)`
- **INDEX**: `(note_id)`, `(location_id)`

#### `note_admins`（ノート管理者）

`credential_admins` / `location_admins` と同じ構造。

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `id` | varchar(36) | PK | CUID2 |
| `note_id` | varchar(36) | NOT NULL, FK → notes (ON DELETE CASCADE) | |
| `user_id` | varchar(36) | NOT NULL, FK → users | |
| `created_at` | timestamptz | NOT NULL, DEFAULT now() | |

- **UNIQUE**: `(note_id, user_id)`
- **INDEX**: `(note_id)`, `(user_id)`

### 3.2 既存テーブルへの変更

**スキーマ変更なし。** ノート機能はすべて新規テーブルで完結する。既存の Credential / Location のメタデータはそのまま残り、ノートは上位のフォールバック層として機能する（§5）。

### 3.3 ER 図

```
organizations
  │ 1
  │ N
notes ─────────────┬──────────────┬──────────────┐
  │ 1              │ 1            │ 1            │ N
  │                │              │              ▼
  │ N              │ N            │ N          teams (owner_team_id)
note_credentials  note_locations  note_admins
  │ N              │ N            │ N
  ▼                ▼              ▼
identity_        identity_       users
credentials      locations
```

`packages/db/src/schema/` に以下を追加する。

- `notes.ts` / `note-credentials.ts` / `note-locations.ts` / `note-admins.ts`
- `index.ts` に re-export を追加
- `relations.ts` に `notesRelations` / `noteCredentialsRelations` / `noteLocationsRelations` / `noteAdminsRelations` を追加し、`identityCredentialsRelations` / `identityLocationsRelations` / `usersRelations` に `notes` 系の `many()` を追加

スキーマ変更後は `pnpm db:erd` を実行して `docs/erd.svg` を再生成し、同一 PR に含めること。

### 3.4 削除時の整合性

| 削除対象 | 挙動 |
|---|---|
| ノート | `note_credentials` / `note_locations` / `note_admins` を DB の ON DELETE CASCADE で削除。加えてサービス層でも `db.transaction()` 内で明示的に削除し、監査ログを記録する |
| Credential | 既存の Credential 削除処理と同一トランザクション内で `note_credentials` の該当行を削除する |
| Location | soft delete（`deleted_at`）のため `note_locations` は残す。ノート詳細では「削除済み」バッジ付きで表示し、実効値の解決対象からは除外する |
| ユーザー | 既存のユーザー削除フローが存在しないため対象外。将来対応時は `note_admins` も同時削除すること |

---

## 4. ビジネスロジック

### 4.1 ノートの作成

1. `title` は必須・組織内一意。重複時は 409 を返す
2. 作成と同時にメンバー（`credentialIds` / `locationIds`）および管理者（`adminUserIds`）を指定できる
3. 作成者は自動的に `note_admins` に追加される（管理者不在のノートを作らないため）
4. `notes` + `note_credentials` + `note_locations` + `note_admins` への書き込みは **1 つの `db.transaction()` で囲む**

### 4.2 メンバーの追加・削除

- 追加は**一括**で受け付ける（`{ credentialIds: string[] }`）。既に所属している ID は無視して冪等に扱う
- 追加時、対象の Credential / Location が**同一 organization に属するか**を必ず検証する（`tenant-validation.ts` の方針に従う）
- 削除は 1 件ずつ。ノートからメンバーを外しても Credential / Location 自体は削除されない
- 1 つの Credential / Location が所属できるノート数に上限は設けない

### 4.3 管理者の管理

- `credential_admins` / `location_admins` と同じ運用（`admin-service.ts` のパターンを踏襲）
- 最後の 1 人の管理者は削除できない（400 を返す）。管理者不在のノートを作らないため
- ノートに管理者を追加しても、配下 Credential / Location の `*_admins` には**書き込まない**。責任範囲はノート単位で保持し、通知時に和集合として解決する（§5.2）

### 4.4 アーカイブ

- `status = 'archived'` にすると一覧の既定表示から外れ、実効値の解決対象からも除外される
- メンバーの紐付けは保持されるため、アーカイブ解除で元の状態に戻せる
- 棚卸しが完了したノート（例: 「退職者 X 引き継ぎ」）はアーカイブでの運用を推奨する

### 4.5 削除

- 物理削除。`note:delete` 権限（admin ロールのみ）が必要
- メンバーが 1 件以上ある場合は、削除確認ダイアログでメンバー件数を明示する
- 履歴を残したい場合はアーカイブを推奨する旨を UI に併記する

---

## 5. 実効値（Effective Value）の解決

ノートのメタデータは、配下 Credential / Location のメタデータが**未設定のときのフォールバック**として機能する。

### 5.1 解決ルール

| 項目 | 解決方法 |
|---|---|
| `sensitivity_level` | 子が設定済み → 子の値。未設定 → 所属する active ノートのうち**最も高い**機密性（critical > high > medium > low） |
| `rotation_period_days` | 子が設定済み → 子の値。未設定 → 所属する active ノートのうち**最も短い**周期（min）。いずれも未設定 → ポリシーのベースライン（既定 90 日） |
| `owner_team` | 子が設定済み → 子の値。未設定 → 所属する active ノートの `owner_team_id` の**集合**（複数ノートに属する場合は全チームが対象） |
| 管理者（通知先） | **常に和集合** — 子の `credential_admins` / `location_admins` ∪ 所属する active ノートの `note_admins` |

**設計意図**: 複数ノートに所属する場合でも決定的かつ安全側（fail-safe）に倒れるルールを採用している。機密性は高い方、ローテーション周期は短い方、責任者は広い方を選ぶことで、グルーピングによってリスク検知が緩むことがない。

`sensitivity_level` は `identity_credentials` では NOT NULL・DEFAULT `'medium'` のため、「未設定」を明示的に表現できない。実効値の解決においては、**Credential が一度も Enrichment されていない（`enriched_at IS NULL`）場合のみ `'medium'` を未設定とみなす**。

### 5.2 適用範囲

| 利用箇所 | 実効値の扱い |
|---|---|
| `risk-assessment-job` のポリシー評価 | 実効値を使用する。ノート由来の値でリスクが判定された場合、`risks` の生成理由に「ノート〈タイトル〉から継承」を含める |
| Slack リスク通知の通知先解決 | 実効値の管理者・管理チームの和集合に対して通知する |
| Inventory 一覧・詳細の表示 | 実効値を表示し、ノート由来の値には「継承元ノート」を示すバッジを付ける |
| Credential / Location の編集フォーム | **生の値**（自身が持つ値）を編集する。ノート由来の値はプレースホルダとして薄字で表示する |

### 5.3 実装方針

実効値の解決は `packages/db/src/services/note-service.ts` に `resolveEffectiveMetadata()` として実装し、Web / jobs から共通利用する。N+1 を避けるため、**複数の Credential / Location をまとめて解決する一括インターフェース**（`resolveEffectiveMetadataBulk(credentialIds, locationIds)`）を用意する。

---

## 6. クエリ実装上の注意（OR 句禁止ルール）

`.claude/rules/sql-no-or-clause.md` により `or()` の使用は原則禁止。ノート機能では以下のクエリが該当するため、**個別クエリ + JS マージ**で実装する。

### 「ある Credential または Location が所属するノート」の取得

```typescript
// NG: or() で note_credentials / note_locations を結合する

// OK: 個別クエリ + JS で noteId を集約
const [byCredential, byLocation] = await Promise.all([
  db.select({ noteId: noteCredentials.noteId })
    .from(noteCredentials)
    .where(inArray(noteCredentials.credentialId, credentialIds)),
  db.select({ noteId: noteLocations.noteId })
    .from(noteLocations)
    .where(inArray(noteLocations.locationId, locationIds)),
])

const noteIds = [...new Set([...byCredential, ...byLocation].map((r) => r.noteId))]

const rows = await db.select()
  .from(notes)
  .where(and(eq(notes.organizationId, organizationId), inArray(notes.id, noteIds)))
```

ノート一覧のフリーワード検索（`title` / `description` / `body` の横断検索）も同様に OR を避け、カラムごとに `ilike` クエリを実行して JS 側で `id` を Set マージする。

---

## 7. API 設計

すべて Next.js Route Handler（`apps/web/src/app/api/notes/`）として実装し、`requirePermission(authCtx, 'note', <action>)` による認可チェックを行う。DB 操作は `packages/db/src/services/note-service.ts` に集約する。

### 7.1 ノート API

| メソッド | パス | 必要権限 | 概要 |
|---|---|---|---|
| `GET` | `/api/notes` | （認証のみ） | ノート一覧 |
| `POST` | `/api/notes` | `note:create` | ノート作成 |
| `GET` | `/api/notes/:noteId` | （認証のみ） | ノート詳細（メンバー・管理者を含む） |
| `PATCH` | `/api/notes/:noteId` | `note:update` | メタデータ更新（アーカイブ含む） |
| `DELETE` | `/api/notes/:noteId` | `note:delete` | ノート削除 |
| `POST` | `/api/notes/:noteId/credentials` | `note:manage_members` | Credential を一括追加 |
| `DELETE` | `/api/notes/:noteId/credentials/:credentialId` | `note:manage_members` | Credential を除外 |
| `POST` | `/api/notes/:noteId/locations` | `note:manage_members` | Location を一括追加 |
| `DELETE` | `/api/notes/:noteId/locations/:locationId` | `note:manage_members` | Location を除外 |
| `POST` | `/api/notes/:noteId/admins` | `note:manage_admins` | 管理者を追加 |
| `DELETE` | `/api/notes/:noteId/admins/:userId` | `note:manage_admins` | 管理者を削除 |
| `GET` | `/api/notes/:noteId/history` | （認証のみ） | 監査ログ一覧 |

#### `GET /api/notes`

クエリパラメータ:

| 名前 | 型 | 既定値 | 説明 |
|---|---|---|---|
| `q` | string | - | `title` / `description` / `body` のフリーワード検索 |
| `status` | `active` \| `archived` \| `all` | `active` | ステータス絞り込み |
| `category` | string | - | カテゴリ絞り込み |
| `teamId` | string | - | 管理チーム絞り込み |
| `adminUserId` | string | - | 管理者絞り込み |
| `credentialId` | string | - | 指定 Credential が所属するノートのみ |
| `locationId` | string | - | 指定 Location が所属するノートのみ |
| `page` / `perPage` | number | 1 / 50 | ページング（`perPage` 上限 100） |

レスポンス:

```json
{
  "notes": [
    {
      "id": "note_xxx",
      "title": "決済基盤",
      "description": "Stripe を用いた本番決済フロー一式",
      "category": "system",
      "status": "active",
      "sensitivityLevel": "critical",
      "ownerTeam": { "id": "team_xxx", "name": "payment" },
      "rotationPeriodDays": 90,
      "credentialCount": 3,
      "locationCount": 8,
      "admins": [{ "id": "user_xxx", "name": "Taro" }],
      "updatedAt": "2026-08-11T10:00:00Z"
    }
  ],
  "total": 12,
  "page": 1,
  "perPage": 50
}
```

#### `POST /api/notes`

```json
{
  "title": "決済基盤",
  "description": "Stripe を用いた本番決済フロー一式",
  "body": "## 概要\n本番決済で使用するキー一式。\n\n## Revoke 手順\n1. Stripe ダッシュボードで ...",
  "category": "system",
  "sensitivityLevel": "critical",
  "ownerTeamId": "team_xxx",
  "rotationPeriodDays": 90,
  "referenceUrl": "https://example.com/runbook",
  "credentialIds": ["cred_a", "cred_b"],
  "locationIds": ["loc_a"],
  "adminUserIds": ["user_xxx"]
}
```

エラーケース:

- `400 Bad Request`: バリデーションエラー（`title` 未指定・文字数超過・不正な列挙値）
- `403 Forbidden`: `note:create` 権限なし
- `404 Not Found`: 指定した Credential / Location / User / Team が組織内に存在しない
- `409 Conflict`: 同名のノートが既に存在する

#### `PATCH /api/notes/:noteId`

`title` / `description` / `body` / `category` / `sensitivityLevel` / `ownerTeamId` / `rotationPeriodDays` / `referenceUrl` / `status` を部分更新する。`null` を明示的に渡した場合は未設定にする。

#### `POST /api/notes/:noteId/credentials`

```json
{ "credentialIds": ["cred_a", "cred_b"] }
```

既に所属している ID は無視し、追加された件数を返す（冪等）。

```json
{ "added": 1, "skipped": 1 }
```

### 7.2 バリデーション（Zod）

`apps/web/src/lib/schemas.ts` に以下を追加し、DB のカラム長と一致させる。

```typescript
export const NOTE_LIMITS = {
  TITLE: 200,
  DESCRIPTION: 500,
  BODY: 5000,
  REFERENCE_URL: 2048,
} as const

export const noteTitleSchema = z.string().min(1).max(NOTE_LIMITS.TITLE)
export const noteBodySchema = z.string().max(NOTE_LIMITS.BODY)
export const noteCategorySchema = z.enum(['system', 'project', 'team', 'audit', 'other'])
export const noteStatusSchema = z.enum(['active', 'archived'])
```

メンバー一括追加の配列長は 1 回あたり **200 件**を上限とする。

### 7.3 既存 API への追加

| API | 変更内容 |
|---|---|
| `GET /api/inventory/credentials` | 各行に `notes: [{ id, title }]`（先頭 3 件）と `noteCount` を追加。一括クエリで解決し N+1 を避ける |
| `GET /api/inventory/locations` | 同上 |
| `GET /api/inventory/credentials/:credentialId` | `notes[]` と `effectiveMetadata`（実効値 + 継承元ノート ID）を追加 |
| `GET /api/inventory/:nhiId` | 同上（Location 詳細） |
| `POST /api/internal/enrichment` | 任意フィールド `noteId` を追加。指定時、作成された Credential を該当ノートに追加する |
| `GET /api/internal/credential-options` | Slack のノート選択用に `notes: [{ id, title }]`（active のみ・上限 100 件）を追加 |

---

## 8. 権限（RBAC）

`packages/shared/src/authorization.ts` に `note` リソースを追加する。

```typescript
export type Resource = 'integration' | 'team' | 'inventory' | 'user' | 'settings' | 'note'
```

| 権限 | admin | member | 備考 |
|---|:---:|:---:|---|
| `note:create` | ✅ | ✅ | 現場が自分の担当システムをノート化できるようにする |
| `note:update` | ✅ | ✅ | アーカイブ（`status` 変更）を含む |
| `note:manage_members` | ✅ | ✅ | メンバーの追加・削除 |
| `note:manage_admins` | ✅ | ✅ | 管理者の追加・削除 |
| `note:delete` | ✅ | ❌ | 複数チームの資産を横断的に束ねるため、削除の影響範囲が広い。member はアーカイブで代替する |

閲覧は組織内の全ユーザーに開放する（`inventory` と同じ方針。ノート単位の ACL は非目標）。

---

## 9. UI 設計

### 9.1 画面一覧

| パス | 画面名 | 概要 |
|---|---|---|
| `/notes` | ノート一覧 | 組織内のノートを一覧・検索 |
| `/notes/:noteId` | ノート詳細 | メタデータ編集・メンバー管理・管理者管理・履歴 |

サイドナビに「Notes」を追加する（Inventory の直下）。

### 9.2 ノート一覧（`/notes`）

```
┌────────────────────────────────────────────────────────────┐
│ Notes                    [🔍 検索] [カテゴリ▼] [+ ノートを作成] │
├────────────────────────────────────────────────────────────┤
│ ┌────────────────────────────────────────────────────────┐ │
│ │ 📓 決済基盤                              Critical  🏷 system│ │
│ │ Stripe を用いた本番決済フロー一式                        │ │
│ │ 🔑 Credential 3   📍 Location 8   👥 @payment           │ │
│ │ 管理者: @taro @hanako            更新: 2026-08-10        │ │
│ └────────────────────────────────────────────────────────┘ │
│ ┌────────────────────────────────────────────────────────┐ │
│ │ 📓 退職者 X 引き継ぎ                        High  🏷 audit │ │
│ │ 🔑 Credential 12  📍 Location 20                        │ │
│ └────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────┘
```

- フィルタ: ステータス（既定 active）/ カテゴリ / 管理チーム / 管理者
- ソート: 更新日時（既定）/ タイトル / メンバー数
- 「+ ノートを作成」は Dialog で開く（タイトル・説明・カテゴリのみの最小フォーム。メンバーは作成後に追加）

### 9.3 ノート詳細（`/notes/:noteId`）

```
┌──────────────────────────────────────────────────────────┐
│ ← Notes                                                   │
│ 📓 決済基盤                        [アーカイブ] [削除] [⋯]  │
│ Stripe を用いた本番決済フロー一式                           │
├─────────────────┬────────────────────────────────────────┤
│ カテゴリ         │ system                                  │
│ 機密性レベル     │ Critical                                │
│ 管理チーム       │ @payment                                │
│ 管理者           │ @taro @hanako            [+ 追加]        │
│ ローテーション周期│ 90日                                    │
│ 参考リンク       │ https://example.com/runbook             │
├─────────────────┴────────────────────────────────────────┤
│ メモ                                             [編集]    │
│  ## 概要                                                  │
│  本番決済で使用するキー一式。                               │
│  ## Revoke 手順                                           │
│  1. Stripe ダッシュボードで ...                            │
├──────────────────────────────────────────────────────────┤
│ Credentials (3)                          [+ 追加]         │
│  🔑 Stripe / API Key      sk_live_••••1234   [外す]       │
│  🔑 Stripe / Webhook Secret                  [外す]       │
│  🔑 AWS / IAM Access Key   ⚠️ ローテ期限超過   [外す]       │
├──────────────────────────────────────────────────────────┤
│ Locations (8)                            [+ 追加]         │
│  📍 repo-A / GitHub Actions / STRIPE_KEY     [外す]       │
│  📍 repo-B / GitHub Actions / STRIPE_KEY     [外す]       │
│  … さらに 6 件を表示                                       │
├──────────────────────────────────────────────────────────┤
│ 履歴                                                      │
│  2026-08-10 14:30  @taro が Credential を 2 件追加         │
│  2026-08-09 10:00  @hanako がメモを更新                    │
└──────────────────────────────────────────────────────────┘
```

- メタデータはインライン編集（`/inventory/:nhiId` と同じ操作感）
- メモ本文は編集ボタンで textarea に切り替え、Markdown をプレーンレンダリングで表示
- 「+ 追加」は検索付きの Dialog を開き、Credential / Location を複数選択して一括追加する
  - 検索は `GET /api/inventory/credentials?q=` / `GET /api/inventory/locations?q=` を利用
  - 既にノートに所属しているものはチェック済み・変更不可で表示

### 9.4 Credential / Location 詳細画面への追加

`/inventory/:nhiId` および `/inventory/credentials/:credentialId` に「所属ノート」セクションを追加する。

```
├──────────────────────────────────────────────────────────┤
│ 所属ノート                                  [+ ノートに追加] │
│  📓 決済基盤                                              │
│  📓 PCI DSS 監査対象                                      │
└──────────────────────────────────────────────────────────┘
```

- メタデータ表示欄でノート由来の実効値には「📓 決済基盤 から継承」バッジを付ける
- 「+ ノートに追加」は既存ノートの選択 Dialog（新規作成もそこから可能）

### 9.5 Storybook

`docs/STORYBOOK.md` の規約に従い、以下のクライアントコンポーネントをストーリー化する（title 階層は `Notes/...`）。

- `Notes/NoteList` / `Notes/NoteCard`
- `Notes/CreateNoteDialog`
- `Notes/NoteDetail/MetadataPanel`
- `Notes/NoteDetail/MemberSection`（Credential / Location 共通）
- `Notes/NoteDetail/AddMemberDialog`
- `Notes/NoteAdminSection`
- `Inventory/NoteBadgeList`（Credential / Location 詳細に置く所属ノート表示）

---

## 10. 他サービスへの影響

### 10.1 slack-app

| 箇所 | 変更内容 |
|---|---|
| Enrichment モーダル | 末尾に「関連ノート（任意）」の `static_select` を追加。`GET /api/internal/credential-options` が返す active ノート（上限 100 件）から選択。選択値は `POST /api/internal/enrichment` の `noteId` として送信する |
| リスク通知の通知先 | 実効値（§5.1）で解決した管理者・管理チームの和集合に送信する。ノートに管理者がいれば、Credential 側が未設定でも通知が届くようになる |
| リスク通知メッセージ | 所属ノートがある場合、`📓 ノート: 決済基盤` の行を追加し、詳細ボタンのリンク先候補にノート詳細を含める |

Slack 側の変更は Web の Internal API 経由で完結する（`apps/slack-app` は `@seiton/db` に依存しない方針を維持）。

### 10.2 jobs/risk-assessment

- ポリシー評価時に `resolveEffectiveMetadataBulk()` を用いて実効値を取得する
- `sensitivity_level` / `rotation_period_days` を条件に持つポリシーは、実効値で評価する
- ノート由来の値で判定されたリスクは、Inbox アイテムの `description` に継承元ノート名を含める

### 10.3 jobs/scanner

影響なし。スキャンはノートを意識しない。

---

## 11. 監査ログ

`packages/db/src/audit-log-constants.ts` に追加する。

```typescript
RESOURCE_TYPES.NOTE = 'note'

AUDIT_ACTIONS = {
  NOTE_CREATE: 'note.create',
  NOTE_UPDATE: 'note.update',
  NOTE_DELETE: 'note.delete',
  NOTE_CREDENTIAL_ADD: 'note_credential.add',
  NOTE_CREDENTIAL_REMOVE: 'note_credential.remove',
  NOTE_LOCATION_ADD: 'note_location.add',
  NOTE_LOCATION_REMOVE: 'note_location.remove',
  NOTE_ADMIN_ADD: 'note_admin.add',
  NOTE_ADMIN_REMOVE: 'note_admin.remove',
}
```

- `resource_id` にはノートの ID を入れる（メンバー追加・削除も含めてノート単位で追跡できるようにする）
- メンバーの一括追加は**追加された ID の配列を 1 レコードの `after` にまとめて**記録する
- 記録はすべてサービス層（`note-service.ts`）で行う

---

## 12. 実装計画

### 12.1 マイグレーション

1. `packages/db/src/schema/` に 4 テーブルを追加し、`drizzle-kit generate` でマイグレーションを生成
2. 既存テーブルの変更はないため、データ移行は不要
3. `pnpm db:erd` で `docs/erd.svg` を再生成

### 12.2 実装順序

| # | 内容 | 成果物 |
|---|---|---|
| 1 | DB スキーマ + マイグレーション + ERD | `packages/db/src/schema/note*.ts` |
| 2 | サービス層 + 単体テスト | `packages/db/src/services/note-service.ts` / `note-service.test.ts` |
| 3 | RBAC・監査ログ定数の追加 | `packages/shared/src/authorization.ts` / `audit-log-constants.ts` |
| 4 | ノート API（CRUD・メンバー・管理者）+ Route Handler テスト | `apps/web/src/app/api/notes/**` |
| 5 | ノート一覧・詳細画面 + Storybook | `apps/web/src/app/(dashboard)/notes/**` |
| 6 | Credential / Location 詳細への「所属ノート」導線 | 既存画面の変更 |
| 7 | 実効値解決の risk-assessment-job への組み込み | `jobs/risk-assessment` |
| 8 | Slack Enrichment モーダルのノート選択・通知先拡張 | `apps/slack-app` / Internal API |

1〜6 が「ノートで束ねて管理できる」状態、7〜8 が「ノートの設定がリスク評価・通知に効く」状態にあたる。PR は 1〜4 / 5〜6 / 7〜8 の 3 本に分割することを想定する。

### 12.3 テスト方針

`CLAUDE.md` のテスト方針に従い、実装と同時に Vitest の単体テストを追加する。最低限カバーすべきケース:

- `note-service`: 作成時のトランザクション、タイトル重複（409）、他組織の Credential / Location 混入の拒否、メンバー一括追加の冪等性、最後の管理者の削除拒否
- `resolveEffectiveMetadata`: 子優先、複数ノート所属時の最大機密性 / 最短ローテ周期 / 管理者和集合、archived ノートの除外、`enriched_at IS NULL` の扱い
- Route Handler: 各エンドポイントの 403（権限不足）/ 404（テナント外）/ 400（バリデーション）

---

## 13. 未決事項

| # | 論点 | 選択肢 | 暫定方針 |
|---|---|---|---|
| 1 | `identity_locations.note` のリネーム | (a) `memo` にリネームして用語衝突を解消 / (b) 現状維持 | (b) 現状維持。API リクエストボディのフィールド名まで影響するため、必要なら別 PR で対応 |
| 2 | ノートの階層構造 | (a) 親子関係を持たせる / (b) フラット | (b) フラット。実効値の解決が複雑になるため、必要性が実運用で確認できてから検討 |
| 3 | ノート単位のリスク集約表示 | (a) ノートに所属する全メンバーのリスクをノート詳細に集約表示 / (b) 個別画面のみ | (a) を将来対応。まずはメンバー行にリスクバッジを出すところまで |
| 4 | Inbox アイテムのノート紐付け | (a) `inbox_items.note_id` を追加してノート単位でトリアージ / (b) 追加しない | (b)。ノート由来のリスクは `description` に継承元を書くことで区別する |
| 5 | ノートのタグ機能 | (a) `tags jsonb` を追加 / (b) `category` のみ | (b)。カテゴリで足りるか運用で確認してから拡張 |
| 6 | ノート単位の ACL | (a) 閲覧制限を設ける / (b) 組織内全公開 | (b)。既存の Inventory と同じ方針を維持 |
