# 仕様書: インテグレーション認証情報のセルフインベントリ（自動管理）

> ステータス: 設計確定（未実装）— 論点は対話レビューで決定済み（§13）
> 最終更新: 2026-08-16

## 1. 背景と目的

### 現状の問題

自動連携（インテグレーション）を接続する際、ユーザーは seiton に認証情報を預ける。

- Google Cloud 連携 → サービスアカウントキー JSON を暗号化して credentials DB に保存
- GitHub 連携 → GitHub App の秘密鍵を環境変数（または credentials DB）で保持

この認証情報は**それ自体が NHI** であり、「seiton という場所に設置されたサービスアカウントキー」という、seiton が管理対象とするものそのものである。しかし現状はインベントリ（`identity_credentials` / `identity_locations`）に登録されず、以下の問題がある。

- **seiton が預かるキーが棚卸しから漏れる** — ローテーション期限超過・過剰権限などのリスク評価が一切かからない
- **「seiton に格納されている」という設置事実が記録されない** — キーの所在一覧に seiton が現れない
- **手動で登録すると管理が破綻する** — ユーザーが善意で手動登録しても、インテグレーション切断やキーローテーションと同期されず、実態と乖離する。また、誤って削除・解除できてしまい「接続中なのにインベントリに存在しない」状態を作れてしまう

### 目的

- インテグレーション接続時に、預かった認証情報を表す **Credential・Location・Note を自動生成**し、seiton 自身をインベントリの第一級の管理対象にする（ドッグフーディング）
- 自動生成したレコードを**システム管理（managed）**としてマークし、**インテグレーションを接続している間はライフサイクル操作（削除・リンク解除・ノートからの除外等）をできないようにする**
- 認証情報のローテーション（上書き）・切断をインベントリ側へ自動反映し、実態との乖離をなくす

### 非目標

- seiton アプリ自身が使う他の秘密情報（DB パスワード・`CREDENTIALS_ENCRYPTION_KEY`・Auth.js シークレット等）のインベントリ化。これらはユーザーが預けたものではなくデプロイ基盤（Terraform / Secret Manager）側の管理物であるため対象外
- 預かったキーの自動ローテーション（将来検討）
- スキャナによる「seiton ストア」のスキャン（自動生成で常に同期されるため不要）

---

## 2. 概要

```
インテグレーション接続（POST /api/integrations）
        │ 同一フローで自動生成
        ▼
┌──────────────────────┐     nhi_links      ┌──────────────────────────┐
│ Identity Credential  │ ←───────────────→ │ Identity Location         │
│ service: Google Cloud │                    │ service: seiton           │
│ keyType: SA Key       │                    │ type: Integration         │
│ hint: 末尾4文字        │                    │       Credential Store    │
│ managed_integration_id│                    │ managed_integration_id    │
└──────────┬───────────┘                    └──────────────────────────┘
           │ note_credentials
           ▼
┌────────────────────────────────┐
│ Note「seiton インテグレーション認証情報」 │  ← 組織に 1 つのシステムノート
│ system_key: integration_credentials │
└────────────────────────────────┘
```

- **Credential** は「連携先サービスのキー」として登録する（例: service = Google Cloud / keyType = Service Account Key）。キーの発行元は連携先サービスだからである
- **Location** は「seiton に格納されている」という設置事実を表す。このために **`seiton` サービスプリセット**と Location タイプ **Integration Credential Store** を新設する
- **Note** は組織に 1 つのシステムノートを自動作成し、seiton が預かる全認証情報を束ねる。運用メモ・責任者を一箇所で管理できる
- 3 レコードとも `managed_integration_id`（または `system_key`）でシステム管理対象と識別し、**接続中はロック**する

### 用語定義

| 用語 | 説明 |
|---|---|
| **管理レコード (Managed Record)** | インテグレーション接続に伴い seiton が自動生成・自動維持する Credential / Location / ノートメンバーシップ |
| **ロック (Lock)** | 対象インテグレーションが存在する間、管理レコードへのライフサイクル操作（§5.3）を 409 で拒否すること |
| **解除 (Release)** | インテグレーション切断・認証情報削除に伴い、管理レコードのロックを外し通常レコード化 or 削除すること（§5.4） |
| **システムノート (System Note)** | `system_key` を持つ自動生成ノート。本仕様では `integration_credentials` の 1 種のみ |

---

## 3. スコープ（対象インテグレーション）

| type | 預かる認証情報 | 管理レコード生成 | 備考 |
|---|---|---|---|
| `gcp` | サービスアカウントキー JSON | ✅ | UI から接続・切断・上書き |
| `github` | GitHub App 秘密鍵 | ✅ | 環境変数ベース。起動時同期（`sync-github-integration.ts`）で upsert |
| `aws`（将来） | IAM ロール ARN | ❌ | ロール ARN は秘密情報ではなくキーを預からないため対象外。AssumeRole ベースの連携は「seiton に格納されたキー」が存在しない |

今後インテグレーションを追加する際は、**秘密情報を預かるものはすべて管理レコード生成の対象とする**ことを原則とする。

---

## 4. データモデル

### 4.1 既存テーブルへの変更

#### `identity_credentials` / `identity_locations`

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `managed_integration_id` | varchar(36) | NULL, FK → integrations | セットされている場合、この行は当該インテグレーションの認証情報を表すシステム管理レコード |

- **INDEX**: `(managed_integration_id)`（両テーブル）
- **UNIQUE**: `identity_credentials.managed_integration_id` / `identity_locations.managed_integration_id` — 1 インテグレーションにつき管理 Credential / Location は各 1 行
- FK は参照整合性のみ（CASCADE / SET NULL は付けない）。切断時の後処理はサービス層が同一トランザクションで明示的に行う（§5.4）
- 既存の `identity_locations.integration_id`（スキャナがどの接続経由で検出したか）とは**意味が異なる**ため別カラムとする。管理 Location の `integration_id` は NULL

#### `notes`

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `system_key` | varchar(50) | NULL | システムノートの機械可読キー。本仕様では `'integration_credentials'` のみ |

- **UNIQUE（部分インデックス）**: `(organization_id, system_key) WHERE system_key IS NOT NULL` — 組織ごとに同種のシステムノートは 1 つ
- タイトルは初期値（§5.1）から変更可能。冪等性の判定はタイトルではなく `system_key` で行う

### 4.2 `seiton` サービスプリセットの新設

`packages/db/src/seeds/service-presets-catalog.ts` に追加する:

```typescript
{
  name: 'seiton',
  displayOrder: 9,
  keyTypes: [],   // seiton 自身が発行するキーは（現時点で）管理対象にしない
  locationTypes: [
    { name: 'Integration Credential Store', key: LOCATION_TYPE_KEYS.SEITON_INTEGRATION_CREDENTIAL_STORE, displayOrder: 0 },
  ],
}
```

- `LOCATION_TYPE_KEYS.SEITON_INTEGRATION_CREDENTIAL_STORE = 'seiton_integration_credential_store'` を `location-type-keys.ts` に追加
- `integrationType` は持たせない（scanner の対象ではないため `autoActivateForIntegration` のマッチ対象にならない）
- 組織での有効化は、最初の管理レコード生成時に `activatePreset` をシステム操作として実行する（既に有効なら no-op）

### 4.3 手動 Location 判定の変更

現在「手動 Location」は `integration_id IS NULL` で判定している（`docs/spec-location-service-type.md`）。管理 Location も `integration_id IS NULL` であるため、判定を以下へ変更する:

> 手動 Location = `integration_id IS NULL AND managed_integration_id IS NULL`

影響箇所: `updateManualLocation` / `deleteManualLocation` の対象判定、手動 Location 一意性インデックスの partial 条件（`identity_locations_manual_service_identifier_unique` に `AND managed_integration_id IS NULL` を追加）、UI の編集可否判定。

### 4.4 マイグレーション

`0020_integration_self_inventory.sql`（番号は実装時点の最新に合わせる）:

1. `identity_credentials.managed_integration_id` / `identity_locations.managed_integration_id` 追加（FK・INDEX・UNIQUE）
2. `notes.system_key` 追加（部分 UNIQUE）
3. 手動 Location 一意性インデックスの張り替え
4. seed（`pnpm db:seed`）で `seiton` プリセット投入
5. 既存インテグレーションのバックフィル（§11）

スキーマ変更後は `pnpm db:erd` で `docs/erd.svg` を再生成すること。

---

## 5. ビジネスロジック

サービス層 `packages/db/src/services/managed-inventory-service.ts`（新規）に集約する。Route Handler からは直接 INSERT/UPDATE/DELETE しない。

### 5.1 接続時の自動生成

`POST /api/integrations`（credential 付き）の成功時、**同一トランザクション**で以下を生成する。credentials DB への保存（別 DB・トランザクション外）が失敗した場合は、管理レコード生成前に中断する（保存成功 → 管理レコード生成の順）。

#### 生成順序

1. `seiton` プリセットサービスを有効化（未有効の場合のみ）
2. 管理 Credential を INSERT
3. 管理 Location を INSERT
4. `nhi_links` で両者をリンク
5. システムノートを upsert（`system_key` で検索。なければ作成）し、`note_credentials` に管理 Credential を追加
6. 監査ログを記録（§9）

#### 生成される値（`gcp` の場合）

| レコード | フィールド | 値 |
|---|---|---|
| Credential | `service` / `keyType` | Google Cloud / Service Account Key（接続時に `autoActivateForIntegration` が有効化済み） |
| | `identifier_hint` | SA キー JSON の `private_key_id` 末尾 4 文字（暗号化前に web 側で抽出。`private_key_id` が無い場合は `client_email` のローカル部末尾 4 文字） |
| | `purpose` | `seiton の Google Cloud 連携（自動スキャン）に使用` |
| | `sensitivity_level` | `high`（組織横断の閲覧権限を持つキーのため） |
| | `rotation_period_days` | `90`（初期値。ユーザーが変更可能） |
| | `last_rotated_at` | 接続日時（キーを新規発行して預ける前提の初期値） |
| | `owner_user_id` | 接続操作を行ったユーザー |
| | `config_url` | `https://console.cloud.google.com/iam-admin/serviceaccounts?project=<projectId>`（projectId が取れる場合のみ） |
| | `enrichment_source` | `'integration'`（新規の値） |
| | `managed_integration_id` | 当該インテグレーション ID |
| Location | `service` / `type` | seiton / Integration Credential Store |
| | `identifier` | インテグレーション ID（不変のため。表示名は変更され得る） |
| | `path` | インテグレーションの `display_name`（表示名変更時に追随更新する） |
| | `config_url` | `/integrations`（アプリ内パス） |
| | `setter_email` | 接続操作を行ったユーザーのメールアドレス |
| | `note`（メモ欄） | `インテグレーション接続時に自動登録されました。切断すると自動的に解消されます。` |
| | `managed_integration_id` | 当該インテグレーション ID |
| ノート | `title` 初期値 | `seiton インテグレーション認証情報` |
| | `system_key` | `integration_credentials` |
| | `category` | `system` |
| | `body` 初期値 | 定型文（`packages/shared/src/managed-note-template.ts` を単一のソースとする。自動管理の説明・切断時の挙動・ローテーション手順へのリンクを含む） |
| | `created_by` / 管理者 | 接続操作を行ったユーザー（管理者不在のノートを作らない既存ルールに従う） |

`github` の場合の差分: keyType = `GitHub App Private Key`、`identifier_hint` = **秘密鍵のフィンガープリント**（正規化済み PEM から導出した SHA-256 の 16 進表現の末尾 8 文字。`fp:xxxxxxxx` 形式。導出は `@seiton/shared/github-private-key` に実装し、暗号化前・監査ログ記録前に計算する）、`purpose` = `seiton の GitHub 連携（自動スキャン）に使用`、`config_url` = `https://github.com/settings/apps`（組織アプリの URL が構成から特定できる場合はそちら）。

フィンガープリントを採用する理由: GitHub は同一 App のまま鍵だけをローテーションするため、App ID では鍵単位の同一性を追えない。フィンガープリントなら環境変数の鍵が差し替わったことを起動時同期で検知できる（§5.5）。フィンガープリントは公開鍵ハッシュ相当であり秘密情報ではない。

#### ノート作成時のタイトル衝突

同名の active な通常ノートが既に存在する場合、`seiton インテグレーション認証情報 (2)` のように連番サフィックスで回避する（システムノートの同一性は `system_key` で担保されるため、タイトルは表示用でしかない）。

### 5.2 認証情報の更新（ローテーション）

`PUT /api/integrations/:id/credential` の成功時、同一トランザクションで管理 Credential を更新する:

- `identifier_hint` を新しいキーの値で更新
- `last_rotated_at = now()`
- `config_url` を新しい構成情報で再計算
- 監査ログ `credential.update`（actor はユーザー）を記録

管理レコードが存在しない場合（バックフィル漏れ・本機能リリース前の接続）は、このタイミングで §5.1 と同様に**生成**する（自己修復）。

インテグレーションの**表示名変更**（`PATCH /api/integrations/:id`）時は、管理 Location の `path` を追随更新する。

### 5.3 ロック（接続中に禁止される操作）

`managed_integration_id` がセットされ、かつ参照先インテグレーションが存在する間、以下を **409 Conflict**（エラーコード `MANAGED_BY_INTEGRATION`、メッセージに対象インテグレーション名と `/integrations` への誘導を含む）で拒否する。判定はサービス層の各変更系関数の先頭で行う（`assertNotManaged(...)`）。

| 対象 | 禁止される操作 | 許可される操作 |
|---|---|---|
| 管理 Credential | 削除 / Revoke（ステータス変更）/ 管理 Location とのリンク解除 | メタデータ編集（purpose・機密性・ローテ周期・オーナー・管理者）/ 他ノートへの紐付け / **他の Location とのリンク追加**（同じキーを別所へも設置している事実は登録してよい） |
| 管理 Location | 削除 / 編集（手動 Location 編集 API の対象外とする） | Location 管理者の設定 |
| システムノート | 削除 / アーカイブ / **管理 Credential メンバーの除外** | タイトル・説明・本文・カテゴリ・管理チームの編集 / 管理者の追加・削除 / 通常 Credential のメンバー追加・除外 |

補足:

- Revoke を禁止する理由: 接続中のキーを「無効化済み」と記録すると実態（seiton が現に使用中）と矛盾する。キーを無効化したい場合は先に認証情報の上書き or 切断を行うべきで、エラーメッセージでそれを案内する
- システムノートのアーカイブ・削除は「管理 Credential メンバーが 1 件以上存在する間」禁止。全インテグレーション切断後（管理メンバーが 0 になった後）は通常ノートと同様に操作できる
- インテグレーション自体の切断・認証情報削除は従来どおり `integration:delete` / `integration:update` 権限で可能。ロックは「インベントリ側からの解消」だけを防ぐ

### 5.4 解除（切断・認証情報削除時の挙動）

#### `DELETE /api/integrations/:id/credential`（認証情報のみ削除）および `DELETE /api/integrations/:id`（切断・デフォルト）

「seiton に格納されている」という事実は消えるが、**連携先サービス側のキー自体は失効していない**。キーの棚卸しが必要な状態はむしろこれからなので、Credential は残す。

同一トランザクションで:

1. `nhi_links` の管理リンクを削除
2. 管理 Location を物理削除（生成の経緯は監査ログに残っている）
3. 管理 Credential の `managed_integration_id` を NULL に更新（**通常 Credential 化**。`status` は `active` のまま、`enrichment_source` は `'integration'` のまま残し出自を追跡可能にする）
4. システムノートのメンバーシップは**維持**（解除後は通常メンバーとして除外可能になる）
5. 監査ログを記録（§9）

解除された Credential は Location 未登録の状態でインベントリに残るため、既存の「未紐付け NHI」リスクルールと、ノート詳細の「Location 未登録」警告が**キーの失効忘れの検知**として機能する。

#### `DELETE /api/integrations/:id?deleteAssociatedData=true`

スキャナ由来データと同じ方針を管理レコードにも適用し、管理 Credential も削除する（`note_credentials` / `credential_admins` を含め既存の削除順序に組み込む）。「キーは連携先でも失効済みで、記録ごと消したい」ケース向け。切断ダイアログの説明文に管理 Credential の扱いを明記する（§7）。

#### 順序の注意

切断処理は現在 `integrations` 行の削除を含むため、FK 制約により**管理レコードの解除を `integrations` 削除より前に**同一トランザクション内で実行する。

### 5.5 GitHub（環境変数同期）の扱い

GitHub 連携は起動時の `sync-github-integration.ts` で upsert される。同期処理の末尾で管理レコードを upsert する。actor は `system`（`actor_id` NULL）。

- 管理レコードが存在しない → §5.1 と同様に生成。`owner_user_id` / `setter_email` は特定できないため NULL。ノート管理者は org admin 全員を初期設定
- 存在する → 環境変数の秘密鍵からフィンガープリントを計算し、保存済み `identifier_hint` と比較する。**異なっていれば鍵がローテーションされたとみなし**、`identifier_hint` と `last_rotated_at` を更新して監査ログを記録する（§5.2 の環境変数版）。同じなら no-op
- 環境変数が撤去された場合の挙動は現行の integration 行の扱いに従い、integration 行が削除されるフローがあればそこで §5.4 が走る

### 5.6 冪等性・自己修復

- 生成は `managed_integration_id` の UNIQUE 制約により重複しない。既存があれば更新（upsert 的挙動）
- ユーザーが管理レコードを消す手段はロックにより存在しないが、万一欠損していた場合（過去データ・障害）は §5.2 の自己修復パスで再生成される
- `seiton` サービスや Location タイプがユーザー操作で無効化されている場合、生成時に再有効化する（既存の `activatePreset` の再有効化フローに乗せる）

---

## 6. API への影響

新規エンドポイントは追加しない。既存 API の挙動変更のみ。

| API | 変更 |
|---|---|
| `POST /api/integrations` | 成功時に管理レコードを自動生成（§5.1）。レスポンスは従来どおり |
| `PUT /api/integrations/:id/credential` | 管理 Credential の更新 / 自己修復生成（§5.2） |
| `PATCH /api/integrations/:id` | 表示名変更時に管理 Location の `path` を追随更新 |
| `DELETE /api/integrations/:id` | 解除処理（§5.4）を削除トランザクションに追加 |
| `DELETE /api/integrations/:id/credential` | 解除処理（§5.4）を追加 |
| `DELETE /api/inventory/credentials/:id` ほか Credential のライフサイクル操作 | 管理 Credential は 409 `MANAGED_BY_INTEGRATION`（§5.3） |
| 手動 Location の編集・削除 API | 管理 Location は対象外（404/400 ではなく 409 `MANAGED_BY_INTEGRATION` を返し理由を伝える） |
| ノートの `PATCH`（アーカイブ）/ `DELETE` / メンバー除外 | システムノート・管理メンバーに対しては 409 `MANAGED_BY_INTEGRATION`（§5.3） |
| `GET /api/inventory/credentials`・`GET /api/inventory/credentials/:id`・`GET /api/inventory/locations`・`GET /api/notes/:noteId` | 各行に `managedIntegration: { id, displayName } \| null`（ノートは `systemKey` も）を追加し、UI がバッジ表示・操作無効化に使う |

エラーレスポンス例:

```json
{
  "error": "この Credential はインテグレーション「Google Cloud (production)」の接続中は削除できません。先にインテグレーションを切断してください。",
  "code": "MANAGED_BY_INTEGRATION",
  "integrationId": "int_xxx"
}
```

---

## 7. UI 設計

### 7.1 バッジと操作の無効化

- 管理 Credential / 管理 Location / システムノートには **`🔒 seiton 管理`** バッジを表示する（Inventory 一覧・詳細・ノート詳細の Credential テーブル共通のコンポーネント `ManagedBadge` を新設）
- ロック対象の操作ボタン（削除・Revoke・リンク解除・ノートからの除外・アーカイブ）は disabled にし、tooltip で「インテグレーション接続中は操作できません。切断は インテグレーション管理 から行えます」と案内する。API 側の 409 は防波堤として残す
- 管理 Credential 詳細に「このキーはインテグレーション『<表示名>』で使用中」の情報行を出し、`/integrations` へのリンクを張る

### 7.2 インテグレーション管理（`/integrations`）

- 接続済みカードに「インベントリで見る」リンクを追加し、管理 Credential 詳細（`/inventory/credentials/:id`）へ遷移できるようにする
- 切断ダイアログの説明文に追記:
  - デフォルト: 「seiton が預かっていた認証情報のインベントリ記録は残ります（Location は解消されます）。連携先サービス側のキーの失効を忘れずに行ってください」
  - `deleteAssociatedData=true`: 「自動登録された Credential も削除されます」

### 7.3 Storybook

既存規約に従い、`ManagedBadge` および表示変更のあるコンポーネント（Credential テーブル行・切断ダイアログ等）のストーリーを追加・更新する。

---

## 8. 権限（RBAC）

新しい権限は追加しない。

- 管理レコードの生成・更新・解除は、インテグレーション操作（`integration:create` / `integration:update` / `integration:delete`、いずれも admin のみ）の**副作用**として実行される。監査ログの actor は操作したユーザー（GitHub 起動時同期のみ `system`）
- 管理レコードのメタデータ編集・ノート操作は、既存の credential / note の権限とリソースレベル認可（ノート管理者 or org admin）に従う
- ロック（§5.3）は権限に**優先**する。org admin であっても接続中は解消できない

---

## 9. 監査ログ

`packages/db/src/audit-log-constants.ts` に追加:

```typescript
AUDIT_ACTIONS = {
  // 既存に追加
  INTEGRATION_MANAGED_INVENTORY_CREATE: 'integration.managed_inventory_create',
  INTEGRATION_MANAGED_INVENTORY_UPDATE: 'integration.managed_inventory_update',
  INTEGRATION_MANAGED_INVENTORY_RELEASE: 'integration.managed_inventory_release',
}
```

- 生成・更新・解除は `resource_type: integration` / `resource_id: integrationId` で 1 レコード記録し、`after` に生成された `credentialId` / `locationId` / `noteId` を含める
- 加えて、Credential / Location / ノート側の履歴画面に表示されるよう、既存の `credential.create` / `location.create` / `note_credential.add` 等も**各リソース側で通常どおり記録**する（ノートのメンバー追加が 2 方向に記録される既存ルールと同じ考え方）
- 秘密情報（キー本体・秘密鍵）は一切記録しない（既存ルール踏襲）。`identifier_hint`・App ID 等の非秘密情報のみ

---

## 10. リスク評価との関係

- 管理 Credential は通常の Credential としてリスク評価の対象になる。これが本機能の主目的の一つであり、**seiton が預かるキー自体のローテーション期限超過（90 日ルール）を seiton 自身が検知・通知する**
- `rotation_period_days = 90` の初期値と `last_rotated_at` の自動更新（§5.2）により、ローテーションフローが「インテグレーションの認証情報を上書き → リスク解消」として閉じる
- Pub/Sub（`nhi-detected` / `note-updated`）基盤の整備後は、生成・解除時に該当トピックへ発行して即時再評価する（`docs/spec-note.md` §5.4 と同様、基盤整備までは発行しない）

---

## 11. 移行（バックフィル）

本機能リリース時点で既に接続済みのインテグレーションに対して、管理レコードを一括生成する。

- マイグレーション後の seed 処理（または一回限りのバックフィルスクリプト）として実装し、**冪等**にする（`managed_integration_id` の有無で判定）
- `identifier_hint` は保存済み credential を復号しないと取れないため、バックフィルでは NULL とする（gcp は次回の認証情報上書き時に §5.2 で、github は次回の起動時同期のフィンガープリント計算（§5.5）で補完される）
- actor は `system`。`owner_user_id` / ノート作成者は特定できないため NULL とし、ノート管理者は org admin 全員を初期設定する（管理者不在を避けるため）
- staging へのデプロイ時は `skip_migration=false` で実行すること（シードにプリセット追加を含むため。`CLAUDE.md` の注意事項参照）

---

## 12. テスト方針

| 対象 | 内容 |
|---|---|
| 単体（`managed-inventory-service.test.ts`） | 生成・更新・解除の各フロー / ロック判定（409）/ 冪等性 / タイトル衝突時の連番 / トランザクション失敗時に部分生成されないこと |
| 単体（既存サービス） | credential / location / note の変更系関数が管理レコードを拒否すること |
| E2E（`apps/web/e2e/`） | GCP 接続 → インベントリに Credential / Location / ノートが現れる → 削除・除外ボタンが無効 → 切断 → Location が解消され Credential が通常化し削除可能になる、の一連フロー。認証情報上書きで `last_rotated_at` が更新されることの確認 |

既存ルールどおり、push 前に `pnpm lint` / `pnpm typecheck` / `pnpm test`、web の画面・API 変更のため `pnpm test:e2e` を通すこと。

---

## 13. 決定事項（2026-08-16 対話レビューで確定）

| # | 論点 | 決定 | 理由 |
|---|---|---|---|
| 1 | ノートの単位 | **組織に 1 つのシステムノート** | 「seiton が預かるキー」という管理単位は 1 つで足り、ノートは束ねるためのものという既存設計に沿う。接続ごとの文脈は各 Credential の `purpose` で表現する |
| 2 | 解除時の Credential の扱い | **通常 Credential 化して残す**（`deleteAssociatedData=true` のときのみ削除） | 切断しても連携先のキーは失効していないため棚卸し対象として残す。revoke 記録は実態と矛盾し得るため採らない |
| 3 | Location の表現 | **`seiton` プリセット新設 + 1 接続 = 1 Location** | 既存 `integration_id`（スキャナ検出元）の流用は意味の衝突・upsert / 一意制約との干渉リスクがある。1 接続 1 行なら切断時の解消が Location 単位で追える |
| 4 | ロックの強さ | **org admin でも接続中は解消不可（権限よりロック優先）**。Revoke も接続中は禁止 | 「解消したければ先に切断」に導線を一本化し、接続中なのにインベントリに存在しない状態を誰も作れないことを不変条件にする |
| 5 | 管理 Credential の他 Location へのリンク | **許可** | 同一キーの使い回しという実態を記録できるべき。ロック対象は「seiton Location とのリンク解除」のみ。将来「複数箇所設置」のリスクルール化を検討 |
| 6 | `sensitivity_level` / `rotation_period_days` の初期値 | **`high` / `90`** | 閲覧専用でも組織横断のメタデータにアクセスできるキーのため high。90 日はベースラインポリシー（90 日ローテ未実施 = medium）と整合し、ローテ忘れ検知のドッグフーディングが成立する |
| 7 | GitHub（環境変数ベース）の扱い | **対象にする**（起動時同期で actor=system として upsert） | GitHub App 秘密鍵も seiton が保持する NHI。除外すると「預かるキーはすべて棚卸し対象」の原則に穴が開く |
| 8 | GitHub の `identifier_hint` | **秘密鍵の SHA-256 フィンガープリント末尾 8 文字**（`fp:xxxxxxxx`） | App ID では鍵単位の同一性を追えない。フィンガープリントなら環境変数の鍵差し替えを起動時同期でローテーションとして検知できる（§5.5） |
| 9 | seiton 自身のアプリシークレット（DB パスワード等） | **対象外** | ユーザーが預けたものではなくデプロイ基盤の管理物であり、マルチテナント上どの組織のインベントリに属するかも定義できない（§1 非目標） |
