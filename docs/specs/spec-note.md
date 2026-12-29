# 仕様書: ノート（Note）による Credential の束ね管理

> ステータス: 実装中（ステップ 1〜6 実装済み）
> 最終更新: 2026-08-12

## 1. 背景と目的

### 現状の問題

現在の seiton は NHI を **Location（所在）** と **Credential（実態）** の 2 層で管理し、メタデータは個別リソースに付与する設計になっている。

しかし実運用では、以下のように**複数の Credential をひとまとまりとして意味付けしたい**ケースが多い。

- 「決済基盤」という 1 つのシステムが、Stripe API Key・Webhook Secret・AWS IAM Key の 3 つの Credential を持つ
- 「退職者 X の引き継ぎ対象」として、部署横断で 20 件の Credential をまとめて棚卸ししたい
- 「PCI DSS 監査対象」としてマークした Credential 群に、共通の責任者・運用メモを持たせたい

この単位が存在しないため、現状では次の問題が起きる。

- **「なぜこのキーが存在するのか」という文脈が残らない** — 個々の `purpose` は書けても、システム全体としての説明・運用手順・関連ドキュメントへのリンクを置く場所がない
- **横断的な棚卸しの単位がない** — Inventory は平坦な一覧のみで、業務的なまとまりで絞り込めない
- **責任者が個別に散る** — `credential_admins` は個別リソースに紐づくため、「このシステムの責任者」を一箇所で管理できない

### 目的

- **ノート（Note）** という第 3 のエンティティを導入し、複数の Credential を業務的な意味の単位で束ねられるようにする
- ノート自体にメモ書き・管理者・管理チームを持たせ、**グループとしての管理情報を一箇所で設定・更新できる**ようにする
- ノート詳細では紐づく Credential を**テーブル形式**で一覧し、機密性・ローテーション周期・Location 未登録をひと目で把握できるようにする
- ノート作成時にメモを**テンプレート**から書き始められるようにする（組織ごとに管理。初期データとして「標準テンプレート」を投入）

### 設計判断の変遷（実運用フィードバックによる変更）

初版仕様からの主な変更点。理由を含めて記録する。

| 変更 | 理由 |
|---|---|
| ノート自体の `sensitivity_level` / `rotation_period_days` を廃止 | 機密性・ローテ周期は Credential ごとの属性として管理するのが自然で、ノート側に持たせると二重管理になる。ノート詳細の Credential テーブルで各 Credential の値を見やすく表示する方式に変更 |
| Location の束ね管理（`note_locations`）を廃止 | Location は Credential 詳細から辿れるため、ノートに直接紐付ける意義が薄い。代わりにノートの Credential テーブルで **Location 未登録**を強調表示する |
| `identity_credentials.sensitivity_level` の nullable 化を撤回 | ノートからのフォールバックがなくなり「未設定」の意味が消えたため、`NOT NULL DEFAULT 'medium'` に戻した |
| メモテンプレート（`note_templates`）を新設 | ノート作成時にメモを書き始めるハードルを下げる |
| テンプレートの「プリセット（編集不可）」概念を廃止し、初期データ投入に変更 | 標準テンプレートも組織ごとに編集したいという要望のため。組織作成時に「標準テンプレート」を `note_templates` へ投入し、以後は通常のテンプレートとして扱う |
| ノートの参考リンク（`reference_url`）を廃止 | 外部リンクはメモ本文に記載する運用で十分なため、専用カラムは持たない |
| メモ（`body`）を Markdown として描画するよう変更 | 手順書・関連リンク・チェックリストを書く欄であり、プレーンテキスト表示では構造が読み取れなかった。描画時サニタイズの方針は §9.6 |

### 非目標（このフェーズでは扱わない）

- ノートの階層構造（親子ノート・入れ子)
- ノート単位の独自リスクポリシー定義
- ノートへの閲覧 ACL

---

## 2. 概要

```
                  ┌─────────────────────────────────┐
                  │            Note                 │
                  │  「決済基盤」                    │
                  │  ─────────────────────          │
                  │  メモ書き（テンプレから作成可）    │
                  │  管理チーム / 管理者              │
                  └─────────────────────────────────┘
                                │ N:N
                                ▼
                  ┌──────────────────────┐            ┌──────────────────┐
                  │ Identity Credentials │ ←nhi_links→ │ Identity         │
                  │ ・Stripe API Key      │            │ Locations        │
                  │ ・Stripe Webhook Sec. │            │ （ノートからは    │
                  │ ・AWS IAM Key         │            │   直接紐付けない） │
                  └──────────────────────┘            └──────────────────┘
```

- ノートは Credential と **N:N** で紐付く（1 つの Credential が複数ノートに属してよい）
- Location はノートに直接紐付けない。Credential 経由で辿る
- ノートは「これらは同じ目的のためにある」という**人間による意味付け**であり、`nhi_links`（物理的な設置事実）とは独立した概念

### 用語定義

| 用語 | 説明 |
|---|---|
| **ノート (Note)** | 複数の Credential を業務的な意味の単位で束ねるエンティティ |
| **メンバー (Member)** | ノートに紐付けられた Credential |
| **ノート管理者 (Note Admin)** | ノートに対して責任を持つユーザー。`note_admins` で管理 |
| **テンプレート (Template)** | ノート作成時にメモの初期値として選択できる定型文。組織ごとに `note_templates` で管理し、権限のあるメンバーが追加・編集・削除できる。組織作成時に「標準テンプレート」が初期データとして投入される |
| **実効値 (Effective Value)** | 通知先（管理チーム・管理者）を、Credential 自身の値と所属ノートの値から解決した結果（§5） |
| **アーカイブ (Archive)** | ノートを `status = 'archived'` にすること。一覧の既定表示から外れ、実効値の解決対象からも除外される |

### 既存の `note` カラムとの用語衝突について

`identity_locations` には既に `note`（varchar 5000）という**個別 Location のメモ欄**が存在する。本仕様のノート（Note）エンティティとは別物である。ノートエンティティのメモ本文カラム名は `body` とし、ドキュメント上も「ノート」と表記して区別する。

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
| `body` | varchar(5000) | NULL | メモ書き本文（Markdown ソースをそのまま保存。描画時にサニタイズする。§9.6 参照） |
| `category` | varchar(50) | NOT NULL, DEFAULT `'other'` | `'system'` / `'project'` / `'team'` / `'audit'` / `'other'` |
| `owner_team_id` | varchar(36) | NULL, FK → teams | 管理チーム |
| `status` | varchar(50) | NOT NULL, DEFAULT `'active'` | `'active'` / `'archived'` |
| `created_by` | varchar(36) | NULL, FK → users | 作成者 |
| `updated_by` | varchar(36) | NULL, FK → users | 最終更新者 |
| `created_at` | timestamptz | NOT NULL, DEFAULT now() | |
| `updated_at` | timestamptz | NOT NULL, DEFAULT now() | |

- **UNIQUE（部分インデックス）**: `(organization_id, title) WHERE status = 'active'` — active なノート間でのみ同名を禁止する。アーカイブ済みノートはタイトルの一意枠を占有しない（アーカイブ後の同名再作成を許可）。アーカイブ解除時に active な同名ノートが存在する場合は 409
- **INDEX**: `(organization_id)`, `(organization_id, status)`, `(owner_team_id)`

#### `note_credentials`（ノート ⇔ Credential）

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `id` | varchar(36) | PK | CUID2 |
| `note_id` | varchar(36) | NOT NULL, FK → notes (ON DELETE CASCADE) | |
| `credential_id` | varchar(36) | NOT NULL, FK → identity_credentials | |
| `created_at` | timestamptz | NOT NULL, DEFAULT now() | |

- **UNIQUE**: `(note_id, credential_id)` / **INDEX**: `(note_id)`, `(credential_id)`

#### `note_admins`（ノート管理者）

`credential_admins` と同じ構造。

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `id` | varchar(36) | PK | CUID2 |
| `note_id` | varchar(36) | NOT NULL, FK → notes (ON DELETE CASCADE) | |
| `user_id` | varchar(36) | NOT NULL, FK → users | |
| `created_at` | timestamptz | NOT NULL, DEFAULT now() | |

- **UNIQUE**: `(note_id, user_id)` / **INDEX**: `(note_id)`, `(user_id)`

#### `note_templates`（メモテンプレート）

組織ごとのテンプレートを保持する。**「標準テンプレート」は初期データとして投入される**:

- 新規組織: サインイン時の組織作成トランザクション（`apps/web/src/lib/sign-in-callback.ts`）で投入。内容は `packages/shared/src/note-template-default.ts` の `DEFAULT_NOTE_TEMPLATE` を単一のソースとする
- 既存組織: マイグレーション `0014_seed_default_note_template.sql` で backfill（同名テンプレートがある組織はスキップ・冪等）

投入後は通常のテンプレートとして扱われ、権限のあるメンバーが自由に編集・削除できる。

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `id` | varchar(36) | PK | CUID2 |
| `organization_id` | varchar(36) | NOT NULL, FK → organizations | |
| `name` | varchar(100) | NOT NULL | テンプレート名 |
| `body` | varchar(5000) | NOT NULL | テンプレート本文 |
| `created_by` | varchar(36) | NULL, FK → users | |
| `updated_by` | varchar(36) | NULL, FK → users | |
| `created_at` | timestamptz | NOT NULL, DEFAULT now() | |
| `updated_at` | timestamptz | NOT NULL, DEFAULT now() | |

- **UNIQUE**: `(organization_id, name)` / **INDEX**: `(organization_id)`

### 3.2 既存テーブルへの変更

**変更なし。** 初版仕様にあった `identity_credentials.sensitivity_level` の nullable 化は撤回済み（`NOT NULL DEFAULT 'medium'` のまま）。

### 3.3 ER 図

```
organizations ──┬───────────────────────────┐
  │ 1           │ 1                         │ 1
  │ N           │ N                         │ N
notes ──────┬──────────┐              note_templates
  │ 1       │ 1        │ N
  │         │          ▼
  │ N       │ N      teams (owner_team_id)
note_credentials  note_admins
  │ N       │ N
  ▼         ▼
identity_  users
credentials
```

スキーマ定義: `packages/db/src/schema/notes.ts` / `note-credentials.ts` / `note-admins.ts` / `note-templates.ts`。スキーマ変更時は `pnpm db:erd` で `docs/erd.svg` を再生成すること。

### 3.4 削除時の整合性

| 削除対象 | 挙動 |
|---|---|
| ノート | `note_credentials` / `note_admins` を ON DELETE CASCADE + サービス層の明示削除（同一トランザクションで監査ログを記録） |
| Credential | 既存の Credential 削除処理と同一トランザクション内で `note_credentials` の該当行を削除する |
| テンプレート | 物理削除。ノートのメモはコピーして保持されるため影響なし |

---

## 4. ビジネスロジック

### 4.1 ノートの作成

1. `title` は必須・active なノート間で組織内一意。重複時は 409
2. メモ（`body`）は作成時に入力できる。テンプレート選択でテンプレートの本文を初期値にできる（コピーであり、テンプレートとの参照関係は持たない）
3. 作成と同時にメンバー（`credentialIds`）・管理者（`adminUserIds`）も指定できる
4. 作成者は自動的に `note_admins` に追加される（管理者不在のノートを作らないため）
5. `notes` + `note_admins` + `note_credentials` への書き込みは 1 つの `db.transaction()` で囲む

### 4.2 メンバーの追加・削除

- 追加は**一括**で受け付ける（`{ credentialIds: string[] }`、1 回あたり上限 200 件）。既に所属している ID は無視して冪等に扱う
- 追加時、対象の Credential が**同一 organization に属するか**を必ず検証する
- 削除は 1 件ずつ。ノートから外しても Credential 自体は削除されない

### 4.3 管理者の管理

- `credential_admins` と同じ運用。最後の 1 人の管理者は削除できない（400）
- ノートに管理者を追加しても、配下 Credential の `credential_admins` には書き込まない。通知時に和集合として解決する（§5）

### 4.4 変更操作のリソースレベル認可

ノートは複数チームの資産を横断的に束ねるため、ロールベースの権限（§8）に加えて**リソースレベルのチェックをサービス層で行う**。

- ノートの更新・アーカイブ・メンバー管理・管理者管理は、**そのノートの管理者（`note_admins`）または org admin のみ**が実行できる。条件を満たさない場合は 403
- 閲覧（GET 系）にはこの制限を適用しない
- `note-service.ts` の `assertNoteManageable(noteId, organizationId, userId, role)` として実装し、各変更系サービス関数の先頭で呼ぶ

### 4.5 アーカイブ

- `status = 'archived'` にすると一覧の既定表示から外れ、実効値の解決対象からも除外される
- メンバーの紐付けは保持されるため、アーカイブ解除で元の状態に戻せる
- アーカイブするとタイトルの一意枠が解放される。棚卸しが完了したノートはアーカイブでの運用を推奨する

### 4.6 削除

- 物理削除。`note:delete` 権限（org admin のみ）が必要。member はアーカイブで代替する
- 削除確認ダイアログでメンバー件数を明示し、アーカイブを推奨する旨を併記する

### 4.7 テンプレートの管理

- 一覧は全ユーザーが取得できる（ノート作成時に使うため）
- 追加・編集・削除は `note:manage_templates` 権限（org admin のみ）。「標準テンプレート」も含めてすべて編集・削除可能
- テンプレート名は組織内一意（409）
- テンプレートを全削除した場合、作成 Dialog のテンプレート選択は空になる（メモの手入力は引き続き可能）

---

## 5. 実効値（Effective Value）の解決

ノートは**通知先（管理チーム・管理者）のみ**を補完する。機密性・ローテーション周期は Credential 自身の属性であり、ノートからは継承しない。

### 5.1 解決ルール

| 項目 | 解決方法 |
|---|---|
| `owner_team` | Credential が設定済み → その値のみ。未設定 → 所属する active ノートの `owner_team_id` の**集合** |
| 管理者（通知先） | **常に和集合** — Credential の `credential_admins` ∪ 所属する active ノートの `note_admins` |

archived ノートは解決対象から除外する。

### 5.2 適用範囲

| 利用箇所 | 実効値の扱い |
|---|---|
| Slack リスク通知の通知先解決 | 実効値の管理者・管理チームの和集合に通知する。ノートに管理者がいれば、Credential 側が未設定でも通知が届く |
| リスク評価 | 機密性・ローテ周期は Credential 自身の値で評価する（ノートは関与しない） |

### 5.3 実装方針

`packages/db/src/services/note-service.ts` の `resolveEffectiveMetadataBulk(credentialIds, organizationId)` として実装済み。N+1 を避けるため一括インターフェースを基本とする。

### 5.4 実効値変更時の再評価（`note-updated` イベント）

> リスク評価は廃止した（[ADR 014](../adr/014-retire-risk-engine.md)）。§5.4 と §10 のうち、リスク評価とリスク通知に関わる部分は当初の設計の記録として残す。

ノートの操作は通知先を変えるため、Pub/Sub トピック **`note-updated`**（発行者: web、購読者: risk-assessment-job）で即時再評価する。

**発行タイミング**（いずれもサービス層のトランザクションコミット後）:

| 操作 | メッセージの評価対象 |
|---|---|
| ノートの `owner_team_id` / `status` の変更 | ノートの全メンバー |
| メンバーの追加・削除 | 追加・削除された Credential のみ |
| ノートの削除 | 削除時点の全メンバー |

**メッセージ形式**:

```json
{
  "organizationId": "org_xxx",
  "noteId": "note_xxx",
  "credentialIds": ["cred_a", "cred_b"]
}
```

`title` / `description` / `body` / `category` の変更は実効値に影響しないため発行しない。

> イベントの発行は実装していない。現状は `updateNote()` が `effectiveValueChanged` フラグを返すところまで実装済み。

---

## 6. クエリ実装上の注意（OR 句禁止ルール）

`.claude/rules/sql-no-or-clause.md` により `or()` の使用は原則禁止。ノート一覧のフリーワード検索（`title` / `description` / `body` の横断検索)は、カラムごとに `ilike` クエリを実行して JS 側で `id` を Set マージする。関連テーブルによる絞り込み（`adminUserId` / `credentialId`）も個別クエリで noteId 集合を求めて積集合を取る。

---

## 7. API 設計

すべて Next.js Route Handler として実装し、`requirePermission(authCtx, 'note', <action>)` による認可チェックを行う。DB 操作は `note-service.ts` / `note-template-service.ts` に集約する。

### 7.1 ノート API

| メソッド | パス | 必要権限 | 概要 |
|---|---|---|---|
| `GET` | `/api/notes` | （認証のみ） | ノート一覧 |
| `POST` | `/api/notes` | `note:create` | ノート作成 |
| `GET` | `/api/notes/:noteId` | （認証のみ） | ノート詳細（Credential テーブル・管理者を含む） |
| `PATCH` | `/api/notes/:noteId` | `note:update` + §4.4 | メタデータ更新（アーカイブ含む） |
| `DELETE` | `/api/notes/:noteId` | `note:delete` | ノート削除 |
| `POST` | `/api/notes/:noteId/credentials` | `note:manage_members` + §4.4 | Credential を一括追加 |
| `DELETE` | `/api/notes/:noteId/credentials/:credentialId` | `note:manage_members` + §4.4 | Credential を除外 |
| `POST` | `/api/notes/:noteId/admins` | `note:manage_admins` + §4.4 | 管理者を追加 |
| `DELETE` | `/api/notes/:noteId/admins/:userId` | `note:manage_admins` + §4.4 | 管理者を削除 |
| `GET` | `/api/notes/:noteId/history` | （認証のみ） | 監査ログ一覧 |

#### `GET /api/notes`

クエリパラメータ: `q`（title / description / body 検索）/ `status`（既定 `active`）/ `category` / `teamId` / `adminUserId` / `credentialId` / `page` / `perPage`（既定 50・上限 100）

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
      "ownerTeam": { "id": "team_xxx", "name": "payment" },
      "credentialCount": 3,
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
  "body": "## 概要\n...",
  "category": "system",
  "ownerTeamId": "team_xxx",
  "credentialIds": ["cred_a", "cred_b"],
  "adminUserIds": ["user_xxx"]
}
```

エラー: 400（バリデーション）/ 403（権限）/ 404（組織外の Credential / User / Team）/ 409（active 同名）

#### `GET /api/notes/:noteId` レスポンスの credentials

ノート詳細の Credential テーブル表示用に、各 Credential の管理属性を含める。

```json
{
  "credentials": [
    {
      "id": "cred_a",
      "serviceName": "Stripe",
      "keyTypeName": "API Key",
      "identifierHint": "1234",
      "sensitivityLevel": "critical",
      "rotationPeriodDays": 90,
      "lastRotatedAt": "2026-05-01T00:00:00Z",
      "status": "active",
      "locationCount": 3,
      "addedAt": "2026-08-01T00:00:00Z"
    }
  ]
}
```

`locationCount` は `nhi_links` の件数。**0 の場合は UI で「未紐付け」バッジを付ける**。

### 7.2 テンプレート API

| メソッド | パス | 必要権限 | 概要 |
|---|---|---|---|
| `GET` | `/api/note-templates` | （認証のみ） | 組織のテンプレート一覧 |
| `POST` | `/api/note-templates` | `note:manage_templates` | カスタムテンプレート作成 |
| `PATCH` | `/api/note-templates/:templateId` | `note:manage_templates` | カスタムテンプレート更新 |
| `DELETE` | `/api/note-templates/:templateId` | `note:manage_templates` | カスタムテンプレート削除 |

**GET レスポンス**（名前順）:

```json
{
  "templates": [
    { "id": "tpl_xxx", "name": "標準テンプレート", "body": "## 概要\n..." },
    { "id": "tpl_yyy", "name": "監査用テンプレート", "body": "## 監査観点\n..." }
  ]
}
```

- 同名の作成・改名は 409

### 7.3 バリデーション（Zod）

`apps/web/src/lib/schemas.ts` の `NOTE_LIMITS`（TITLE 200 / DESCRIPTION 500 / BODY 5000）と各スキーマを DB カラム長と一致させる。テンプレート名は 100。メンバー一括追加は 1 回あたり 200 件まで。

### 7.4 既存 API への追加（未実装・ステップ 7〜8）

| API | 変更内容 |
|---|---|
| `GET /api/inventory/credentials` | 各行に `notes: [{ id, title }]` と `noteCount` を追加（一括クエリで N+1 回避） |
| `POST /api/internal/enrichment` | 任意フィールド `noteId` を追加。指定時、作成された Credential を該当ノートに追加 |
| `GET /api/internal/notes`（新規） | Slack の `external_select` 用ノート検索（`q` / `limit`） |

---

## 8. 権限（RBAC）

`packages/shared/src/authorization.ts` の `note` リソース。

| 権限 | admin | member | 追加のリソースレベル条件（§4.4） | 備考 |
|---|:---:|:---:|---|---|
| `note:create` | ✅ | ✅ | なし | 現場が自分の担当システムをノート化できるようにする |
| `note:update` | ✅ | ✅ | ノート管理者 or org admin | アーカイブ（`status` 変更）を含む |
| `note:manage_members` | ✅ | ✅ | ノート管理者 or org admin | メンバーの追加・削除 |
| `note:manage_admins` | ✅ | ✅ | ノート管理者 or org admin | 管理者の追加・削除 |
| `note:delete` | ✅ | ❌ | なし（org admin のみのため） | member はアーカイブで代替 |
| `note:manage_templates` | ✅ | ❌ | なし | テンプレートは組織共有の設定のため org admin 限定 |

閲覧（ノート・テンプレートとも）は組織内の全ユーザーに開放する。

---

## 9. UI 設計

### 9.1 画面一覧

| パス | 画面名 | 概要 |
|---|---|---|
| `/notes` | ノート一覧 | 検索・フィルタ・作成 Dialog・テンプレート管理 Dialog |
| `/notes/:noteId` | ノート詳細 | ノート情報・メモ・Credential テーブル・管理者・履歴 |

サイドナビに「Notes」を表示（Inventory の直下）。

### 9.2 ノート一覧（`/notes`）

- 1 行 1 件の一覧（タイトル・説明・カテゴリ・管理チーム・管理者・Credential 数・更新日時）
- フィルタ: ステータス（既定はアーカイブを除く）/ カテゴリ。フリーワード検索（デバウンス付き）。条件とページは URL に残し、詳細から「Notes に戻る」で同じ表示に戻る
- 「ノートを作成」Dialog: タイトル・説明・カテゴリ・**メモ（テンプレート選択付き）**
  - テンプレートを選択するとメモ欄に本文がコピーされる。手入力済みの場合は上書き確認
- 「テンプレートを管理」ボタン（`note:manage_templates` 保持者のみ表示）: テンプレートの一覧・追加・編集・削除を行う Dialog。「標準テンプレート」を含む全テンプレートが編集・削除可能

### 9.3 ノート詳細（`/notes/:noteId`）

```
┌──────────────────────────────────────────────────────────────┐
│ ← Notes に戻る                                                │
│ 決済基盤               [編集する] [アーカイブする] [削除する]     │
├──────────────────────────────────────────────────────────────┤
│ ノート情報                                                     │
│  説明: Stripe を用いた本番決済フロー一式                          │
│  カテゴリ: システム   管理チーム: payment                         │
├──────────────────────────────────────────────────────────────┤
│ メモ                                              [メモを編集]  │
│  ## 概要 ...                                                  │
├──────────────────────────────────────────────────────────────┤
│ Credential (3)                             [+ Credential を追加] │
│  名前               機密レベル  ローテーション間隔  最終ローテーション  Location │
│  決済の本番キー       Critical   90日            2026/05/01       3 箇所   │
│   Stripe / API Key                                            │
│  Stripe / Webhook   High       —               —                未紐付け │
├──────────────────────────────────────────────────────────────┤
│ 管理者 (2)                                     [+ 管理者を追加]  │
├──────────────────────────────────────────────────────────────┤
│ 変更履歴                                                      │
└──────────────────────────────────────────────────────────────┘
```

- **Credential テーブル**が中心。機密レベル・ローテーション間隔・最終ローテーション・Location 設置数を列で表示
- 「編集する」で、タイトル・説明・カテゴリ・管理チームを 1 つのフォームでまとめて変更する
- **Location に紐付いていない（`locationCount === 0`）行には「未紐付け」バッジ**を付ける
- Credential の名前を主に、サービス/種別と識別子ヒントを従に表示する。名前が未設定ならサービス/種別を主にする
- 名前のリンクから Credential 詳細（`/inventory/credentials/:id`）へ遷移
- 「Credential を追加」は検索付き Dialog で Credential を複数選択して一括追加

### 9.4 Credential 詳細画面への追加

`/inventory/credentials/:credentialId` に「所属ノート」セクションを表示する（`GET /api/notes?credentialId=` を利用）。Location 詳細（`/inventory/:nhiId`）には表示しない。

セクションから以下の操作ができる:

- **ノートに紐付け**: 検索付き Dialog（共通コンポーネント `MultiSelectPickerDialog`）で active なノートを複数選択し、`POST /api/notes/:noteId/credentials` で紐付ける。候補の検索は `GET /api/notes?q=` のサーバー側検索（デバウンス付き）で行い、1 ページ（100 件）に収まらないノートにも検索で到達できる。紐付け済みのノートは選択不可として表示（判定は所属ノートの状態から描画時に導出）。リソースレベル認可（§4.4）により、ノート管理者でも org admin でもないノートへの紐付けは 403 になり、失敗したノートをまとめて通知する
- **ノートを作成**: `CreateNoteDialog` を再利用し、`POST /api/notes` の `credentialIds` に当該 Credential を指定して「この Credential が紐付いた状態」でノートを作成する

### 9.5 Storybook

`Dashboard/Notes/...` 階層。主要コンポーネント: `NoteList` / `CreateNoteDialog` / `NoteTemplateManagerDialog` / `NoteDetail/NoteInfoSection` / `NoteDetail/NoteEditForm` / `NoteDetail/NoteBodySection` / `NoteDetail/NoteCredentialTable`、`Dashboard/Inventory/RelatedNoteList`。メンバー追加・ノート紐付けの複数選択 Dialog は共通コンポーネント `Components/MultiSelectPickerDialog` に集約されている。Markdown の描画は `Components/MarkdownContent` に切り出しており、危険な入力の無害化を確認する `UnsafeInput` ストーリーを持つ。

### 9.6 メモの Markdown レンダリング（XSS 対策）

ノートのメモ（`notes.body`）は **Markdown** で記入し、詳細画面では描画された結果を表示する。メモは組織メンバーが自由に書ける自由記述欄であり、**同一組織の他メンバーが閲覧する**。悪意あるメンバー・アカウント乗っ取り・外部から貼り付けられた文面の混入を想定し、以下の方針で保存・描画する。

#### 保存の方針

- **保存するのは Markdown ソースそのもの**。保存時にサニタイズ・HTML 化は行わない
  - 理由 1: サニタイズ済み HTML を保存すると、後からサニタイズ規則を強化しても既存データには効かない（防御を後追いで適用できない）
  - 理由 2: ユーザーが書いた原文を保った方が再編集・差分表示・全文検索（`GET /api/notes?q=`）で扱いやすい
- 保存時のバリデーションは既存どおり **最大 5000 文字**（`varchar(5000)` と Zod の両方で担保）。パーサへ巨大入力を渡さないための DoS 対策も兼ねる
- Markdown 化にあたり **DB スキーマ・API の変更は不要**（`body` の意味づけが変わるだけ）

#### 描画の方針

描画は `apps/web/src/components/markdown-content.tsx`（`MarkdownContent`）に集約する。実装は `react-markdown` + `remark-gfm` + `rehype-sanitize`。

| 分類 | 記法 |
|---|---|
| 対応する記法 | 見出し / 段落 / 強調（`**` `*`）/ 打ち消し線 / 箇条書き・番号付きリスト / タスクリスト / 引用 / 水平線 / インラインコード / コードブロック / テーブル / リンク（`[]()` および GFM の自動リンク）/ 脚注 |
| 対応しない記法 | 生 HTML / 画像の表示 / 数式 / 任意の HTML 属性・`class` 指定 |

- **単一の改行はそのまま改行として描画する**（`remark-breaks`）。CommonMark の既定では単一改行は空白へ畳み込まれるが、メモ欄は「改行したら改行される」ことを期待して書かれており、**Markdown 化以前に書かれた既存のメモが 1 行に潰れてしまう**ため。段落の区切りは従来どおり空行で行う
- **脚注（`[^1]`）は日本語ラベルで描画する**。見出しを「脚注」、戻りリンクの説明を「本文へ戻る」に差し替える（`remarkRehypeOptions`）。脚注の参照リンクは同一ページ内のフラグメント（`#user-content-fn-1`）を使うため、URL の allowlist でもフラグメントを許可している
- **見出しレベルは h4 以下へずらす**。メモはセクション見出し（`h3` の「メモ」）の配下にあるため、`#` → `h4`、`##` → `h4`、`###` → `h5`、`####` 以降 → `h6` として描画し、見出し階層が飛ばないようにする
- **編集中はタブでプレビューを切り替えられる**（「編集」/「プレビュー」）。保存前に描画結果を確認できる
- 作成 Dialog のメモ欄には「Markdown で記述できます」の注記を出す（プレビューは詳細画面側で行う）

#### XSS 対策（多層防御）

| # | 対策 | 内容 |
|---|---|---|
| 1 | **innerHTML を使わない** | `react-markdown` は AST から React 要素を組み立てるため `dangerouslySetInnerHTML` を経由しない。テキストは React が自動でエスケープする |
| 2 | **生 HTML を要素にしない** | `rehype-raw` を導入しないため、Markdown 中の HTML は要素として解釈されない。さらに独自の remark プラグインで HTML ノードをテキストノードへ変換し、`<script>alert(1)</script>` は**エスケープされた文字列としてそのまま表示**する（黙って消えると「効いていない」のか「消えた」のか利用者が判別できないため） |
| 3 | **allowlist によるサニタイズ** | `rehype-sanitize`（GitHub 相当の既定スキーマ）を通し、想定外のタグ・属性・イベントハンドラを除去する。1・2 で防げている前提の**二重の防御**であり、将来プラグインを追加したときの取りこぼしを受け止める |
| 4 | **リンク URL のスキーム allowlist** | `apps/web/src/lib/markdown-url.ts` の `sanitizeMarkdownUrl` で `http:` / `https:` / `mailto:` と、同一オリジンのルート相対パス（`/notes/xxx`）・同一ページ内のフラグメント（`#user-content-fn-1`）のみを許可する。`javascript:` / `data:` / `vbscript:` / `file:` / `blob:` や、プロトコル相対 URL（`//example.com`）は**リンクにせず文言だけをテキストとして残す**。判定前に ASCII 制御文字・空白を除去し、`java\nscript:` のような難読化を潰す |
| 5 | **外部リンクの `rel` / `target`** | 外部リンクは `target="_blank"` + `rel="noopener noreferrer nofollow"`。`noopener` で reverse tabnabbing を、`noreferrer` でノート ID や社内 URL の Referer 漏洩を防ぐ |
| 6 | **画像を描画しない** | `![alt](url)` は `<img>` を出さず「[画像は表示されません: alt]」と代替表示する。外部ホストの画像を読み込むと**閲覧者の IP アドレス・User-Agent が第三者に渡り、誰がいつどのノートを見たかを外部から観測できてしまう**ため。生 HTML の `<img onerror=...>` は #2・#3 で無害化される |
| 7 | **チェックボックスの属性を信用しない** | タスクリストの `<input>` は渡された属性をそのまま使わず、常に `type="checkbox"` + `disabled` + `readOnly` で描画する |
| 8 | **入力長の上限** | 5000 文字上限により、パーサを狙った ReDoS・巨大入力による描画のハングを抑える |

**Slack など他サービスへ転送する場合の注意**: `body` は Markdown ソースであり、HTML としてサニタイズ済みの文字列ではない。web 以外の経路（Slack メッセージ等）でメモを表示する場合は、その出力先の仕様に沿って改めてエスケープすること。

**CSP との関係**: web は Content-Security-Policy を返す（[spec-web.md §4](spec-web.md)）。外部のスクリプトの読み込みと、外部への通信・画像の読み込み・フォームの送信は、ブラウザが止める。ただし `script-src` に `'unsafe-inline'` を残しているため、**描画の経路に穴があった場合のインラインスクリプトの実行は防げない**。上の対策を緩めないこと。インラインスクリプトまで止めるには nonce が要る。採用していない理由は [ADR 041](../adr/041-security-response-headers.md)。

#### テスト

| 対象 | ファイル |
|---|---|
| URL のスキーム検証（難読化含む） | `apps/web/src/lib/markdown-url.test.ts` |
| 描画結果の検証（記法・XSS 無害化） | `apps/web/src/components/markdown-content.test.tsx`（`react-dom/server` で静的描画して検証。jsdom は使わない） |
| 画面上の挙動 | `apps/web/e2e/notes.spec.ts`「メモを Markdown として描画し、危険な入力を無害化する」 |

---

## 10. 他サービスへの影響（未実装・ステップ 7〜8）

### 10.1 slack-app

| 箇所 | 変更内容 |
|---|---|
| Enrichment モーダル | 末尾に「関連ノート（任意）」の **`external_select`** を追加。Bolt の options ハンドラで `GET /api/internal/notes?q=` を呼ぶ。選択値は `POST /api/internal/enrichment` の `noteId` として送信 |
| リスク通知の通知先 | 実効値（§5.1）で解決した管理者・管理チームの和集合に送信 |
| リスク通知メッセージ | 所属ノートがある場合、`📓 ノート: 決済基盤` の行を追加 |

### 10.2 jobs/risk-assessment

- `note-updated` サブスクライバを追加し、対象 Credential のリスク・通知先を再解決する
- リスク評価自体は Credential 自身の属性で行う（ノートは通知先のみに関与）

### 10.3 jobs/scanner

影響なし。

---

## 11. 監査ログ

`packages/db/src/audit-log-constants.ts`:

```typescript
RESOURCE_TYPES.NOTE = 'note'
RESOURCE_TYPES.NOTE_TEMPLATE = 'note_template'

AUDIT_ACTIONS = {
  NOTE_CREATE: 'note.create',
  NOTE_UPDATE: 'note.update',
  NOTE_DELETE: 'note.delete',
  NOTE_CREDENTIAL_ADD: 'note_credential.add',
  NOTE_CREDENTIAL_REMOVE: 'note_credential.remove',
  NOTE_ADMIN_ADD: 'note_admin.add',
  NOTE_ADMIN_REMOVE: 'note_admin.remove',
  NOTE_TEMPLATE_CREATE: 'note_template.create',
  NOTE_TEMPLATE_UPDATE: 'note_template.update',
  NOTE_TEMPLATE_DELETE: 'note_template.delete',
}
```

- ノートの CRUD・管理者変更は `resource_id = noteId` で記録
- **メンバーの追加・削除は 2 方向に記録する**: ノート側（一括で 1 レコード）+ Credential 側（1 件ずつ、`after` に `{ noteId, noteTitle }`）。Credential の履歴画面に「ノートに追加された」が表示されるようにするため
- 記録はすべてサービス層で、本体の書き込みと同一トランザクション内で行う

---

## 12. マイグレーション履歴

| ファイル | 内容 |
|---|---|
| `0012_add_notes.sql` | 初版: notes / note_credentials / note_locations / note_admins 作成、sensitivity nullable 化 |
| `0013_notes_feedback.sql` | フィードバック反映: notes から機密性・ローテ周期を削除、note_locations 廃止、sensitivity NOT NULL 復元、note_templates 新設 |
| `0014_seed_default_note_template.sql` | 既存組織へ「標準テンプレート」を初期データとして backfill（冪等） |
| `0015_drop_note_reference_url.sql` | ノートの参考リンク（`reference_url`）を削除 |

---

## 13. 未決事項

| # | 論点 | 選択肢 | 暫定方針 |
|---|---|---|---|
| 1 | `identity_locations.note` のリネーム | (a) `memo` にリネーム / (b) 現状維持 | (b) 現状維持 |
| 2 | ノートの階層構造 | (a) 親子関係 / (b) フラット | (b) フラット |
| 3 | ノート単位のリスク集約表示 | (a) ノート詳細にリスクを集約表示 / (b) 個別画面のみ | Credential テーブルに Location 未登録の警告までは実装済み。リスクバッジの表示は将来対応 |
| 4 | Inbox アイテムのノート紐付け | (a) `inbox_items.note_id` を追加 / (b) 追加しない | (b) |
| 5 | ノートのタグ機能 | (a) `tags jsonb` / (b) `category` のみ | (b) |
| 6 | ノート単位の閲覧 ACL | (a) 設ける / (b) 組織内全公開 | (b) |
| 7 | テンプレートの member への開放 | (a) `note:manage_templates` を member にも付与 / (b) org admin のみ | (b) で開始。運用で不便なら開放を検討 |
