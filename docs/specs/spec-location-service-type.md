# 仕様書: Location にサービス + タイプを設定できるようにする / Manual インテグレーションの廃止

> ステータス: 実装済み
> 最終更新: 2026-08-13

## 1. 背景と目的

### 現状の問題

**1. Integrations に「Manual」が表示される**

`identity_locations.integration_id` が NOT NULL のため、手動で Location を登録する際に
`createManualLocation()` が組織ごとにダミーの `integrations` 行（`type = 'manual'`, displayName "Manual"）を
作成・使い回している。この行が `GET /api/integrations` にそのまま含まれ、Integrations 画面に
「Manual」というカードが表示されてしまう。Integrations は**自動で連携される外部サービスのみ**を
表示する画面であるべきで、手動登録の受け皿はインテグレーションではない。

**2. Location のサービス・タイプが硬直的**

- 手動 Location 作成時のサービス選択は `github` / `aws` / `gcp` / `other` の 4 択（enum ハードコード）で、
  「社内 Vault」「1Password」のような組織独自の置き場を表現できず、すべて `other` に潰れる
- `location_type` は自由文字列で、スキャナが書く値（`github_repo_secret` 等）と手動登録の `manual` が
  同じカラムに混在し、関係性が管理されていない
- Credential 側は #67 でサービス + キータイプの階層構造（プリセット + 組織カスタム）に移行済みであり、
  Location だけが取り残されて非対称になっている

### 目的

- **Manual インテグレーションを廃止**し、Integrations には自動連携（GitHub / AWS / Google Cloud）のみを表示する
- **Location にもサービス → タイプの階層構造**を導入し、Credential と同様にプリセット + 組織カスタムで管理できるようにする
- サービスが決まるとタイプの選択肢が自動で絞り込まれ、DB レベルの FK 制約でデータ不整合を防ぐ

### 非目標

- インテグレーション（自動連携）の種類追加
- スキャン対象の拡張（スキャナが検知する Location 種別は現状のまま）

---

## 2. 概要

Credential のサービス / キータイプ（`docs/specs/spec-credential-service-keytype.md`）と同型の構造を Location に導入する。

```
[グローバルプリセット]              [組織ごとのデータ]

┌────────────────────┐   有効化    ┌────────────────────┐
│ Location Service   │ ─────────→ │ Location Services  │ ← カスタム追加も可能
│ Presets            │            │ (GitHub, 社内Vault…)│
│ (GitHub, AWS, GCP) │            └────────────────────┘
└────────────────────┘                     │
        │                                  ▼
        ▼                          ┌────────────────────┐
┌────────────────────┐   有効化    │ Location Types     │ ← カスタム追加も可能
│ Location Type      │ ─────────→ │ (Actions Secret,   │
│ Presets            │            │  KV エントリ…)      │
└────────────────────┘            └────────────────────┘
                                           │ FK 参照
                                           ▼
                                  ┌────────────────────┐
                                  │ Identity Locations │
                                  └────────────────────┘
```

### 用語定義

| 用語 | 説明 |
|---|---|
| **サービス (Location Service)** | Location が存在する場所のサービス（例: GitHub, AWS, 社内 Vault）。インテグレーション（自動連携の接続設定）とは別概念 |
| **タイプ (Location Type)** | サービス内での置き場の種類（例: Repository Secret, Secret Manager, KV エントリ） |
| **プリセット (Preset)** | システム提供の定義済みサービス・タイプ。編集・削除不可。スキャン対象（GitHub / AWS / Google Cloud）に対応 |
| **カスタム (Custom)** | 組織が独自に追加したサービス・タイプ。編集・削除可 |
| **手動 Location** | スキャンではなくユーザーが登録した Location。`integration_id IS NULL` で表現する |

### インテグレーションとサービスの関係

- **インテグレーション** = 自動連携の接続設定（credentials・スキャン状態を持つ）。Integrations 画面に表示するのはこれのみ
- **サービス** = Location の分類。プリセットサービスは `integration_type` を持ち、対応するインテグレーション作成時に自動有効化される
- スキャナが作る Location: `integration_id` あり + プリセット由来のサービス / タイプ
- 手動 Location: `integration_id` なし（NULL）+ 任意のサービス / タイプ（プリセットでもカスタムでも可）

---

## 3. データモデル

### 3.1 新規テーブル

#### `location_service_presets`（グローバル）

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `id` | varchar(36) | PK | CUID2 |
| `name` | varchar(100) | NOT NULL, UNIQUE | サービス名（例: "GitHub"） |
| `integration_type` | varchar(50) | NULL | 対応する integrations.type（"github" / "gcp" / "aws"）。自動有効化とスキャナの解決に使用 |
| `display_order` | integer | NOT NULL, DEFAULT 0 | 表示順 |
| `created_at` / `updated_at` | timestamptz | NOT NULL, DEFAULT now() | |

#### `location_type_presets`（グローバル）

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `id` | varchar(36) | PK | CUID2 |
| `service_preset_id` | varchar(36) | NOT NULL, FK → location_service_presets | 親サービスプリセット |
| `name` | varchar(100) | NOT NULL | タイプ表示名（例: "Repository Secret"） |
| `key` | varchar(50) | NOT NULL, UNIQUE | 機械可読キー（例: `github_repo_secret`）。スキャナの解決・既存データ移行に使用 |
| `display_order` | integer | NOT NULL, DEFAULT 0 | |
| `created_at` / `updated_at` | timestamptz | NOT NULL, DEFAULT now() | |

- **UNIQUE**: `(service_preset_id, name)`

> Credential 側は表示名でスキャナが解決しているが、Location では表示名の変更に耐えるよう
> `key` による解決とする（表示名は将来自由に変えられる）。

#### `location_services`（組織ごと）

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `id` | varchar(36) | PK | CUID2 |
| `organization_id` | varchar(36) | NOT NULL, FK → organizations | |
| `preset_id` | varchar(36) | NULL, FK → location_service_presets | プリセット由来の場合にセット。カスタムは NULL |
| `name` | varchar(100) | NOT NULL | プリセット有効化時はプリセット名をコピー |
| `is_active` | boolean | NOT NULL, DEFAULT true | 無効化時に false |
| `created_at` / `updated_at` | timestamptz | NOT NULL, DEFAULT now() | |

- **UNIQUE**: `(organization_id, preset_id)`（preset_id が NOT NULL の場合のみ・部分インデックス）
- **UNIQUE**: `(organization_id, name)`

#### `location_types`（組織ごと）

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `id` | varchar(36) | PK | CUID2 |
| `service_id` | varchar(36) | NOT NULL, FK → location_services (ON DELETE CASCADE) | 親サービス |
| `preset_id` | varchar(36) | NULL, FK → location_type_presets | プリセット由来の場合にセット |
| `name` | varchar(100) | NOT NULL | タイプ表示名 |
| `key` | varchar(50) | NULL | プリセット由来の場合にプリセットの key をコピー。カスタムは NULL |
| `created_at` / `updated_at` | timestamptz | NOT NULL, DEFAULT now() | |

- **UNIQUE**: `(service_id, preset_id)`（preset_id が NOT NULL の場合のみ・部分インデックス）
- **UNIQUE**: `(service_id, name)`

### 3.2 既存テーブルの変更

#### `identity_locations`

| 変更 | カラム | 説明 |
|---|---|---|
| **変更** | `integration_id` | NOT NULL → **NULL 許可**。手動 Location は NULL（Manual インテグレーション廃止の根治） |
| **削除** | `integration_type` | varchar(50)。サービスの FK で置き換え（プリセットサービスの integration_type から導出可能） |
| **削除** | `location_type` | varchar(50)。タイプの FK で置き換え |
| **追加** | `service_id` | varchar(36), NOT NULL, FK → location_services |
| **追加** | `type_id` | varchar(36), NOT NULL, FK → location_types |

**一意性**:

- スキャナ由来: `UNIQUE (integration_id, type_id, identifier)`（既存の `(integration_id, location_type, identifier)` を FK 化して踏襲）
- 手動: `UNIQUE (organization_id, service_id, identifier) WHERE integration_id IS NULL`（部分インデックス。
  従来は全手動 Location が単一の manual インテグレーションに属していたため実質 org 単位の一意性だったが、
  今後はサービスごとに同名 identifier を許容する）

**アプリケーション層バリデーション**: `type_id` が参照する `location_types.service_id` が `service_id` と
一致することを INSERT / UPDATE 時にサービス層で検証する（Credential の `validateServiceKeyTypeBelongsToOrg` と同じ）。

#### `integrations`

スキーマ変更なし。`type = 'manual'` の行はマイグレーションで削除する（§8）。
API の作成スキーマ（`github` / `aws` / `gcp`）に `manual` は元々含まれないため、以後この type の行は発生しない。

### 3.3 削除時の整合性

| 対象 | 挙動 |
|---|---|
| サービスの無効化 | 参照している `identity_locations` が存在する場合はエラー（Credential 側 §5.2 と同じ）。存在しない場合は `is_active = false`（タイプは残し、再有効化で復元） |
| カスタムサービス / タイプの削除 | プリセット由来は削除不可。`identity_locations` から参照されている場合は削除不可（FK + アプリ層エラー） |
| インテグレーションの削除 | 対応するサービスの自動無効化は行わない（Location が紐付いている可能性があるため） |
| 手動 Location の編集・削除 | Location 詳細画面から識別子・サービス・タイプ・Note の更新と削除（soft-delete + `nhi_links` 削除）が可能。**スキャナ由来（`integration_id` あり）は対象外** — 次回スキャンの upsert で識別子が復元され `deleted_at` もクリアされるため、アプリ層で拒否する |

---

## 4. プリセット一覧

現行スキャナが書き込む `location_type` 文字列を `key` として引き継ぐ。

| サービス | integration_type | タイプ（name / key） |
|---|---|---|
| GitHub | github | Repository Secret / `github_repo_secret`, Organization Secret / `github_org_secret`, Environment Secret / `github_env_secret`, Repository / `github_repo` |
| Google Cloud | gcp | Secret Manager / `gcp_secret_manager` |
| AWS | aws | Secrets Manager / `aws_secrets_manager` |
| Cloudflare | `cloudflare` | Workers Secret / `cloudflare_workers_secret`, Secrets Store / `cloudflare_secrets_store`, Pages Secret / `cloudflare_pages_secret` |
| 1Password | - | Vault Item / `onepassword_vault_item` |
| Devin | `devin` | Secret / `devin_secret` |

> 最新の一覧の正本は `packages/db/src/seeds/service-presets-catalog.ts`（および
> `docs/specs/spec-unified-service.md` §3 のカタログ表）。この表は仕様策定時のスナップショットに
> Cloudflare / 1Password 追加分を反映したもの。

> NOTE: 当初は Service Account Key / `gcp_sa_key`・IAM Access Key / `aws_iam_key` も
> location タイププリセットに含めていたが、これらはキーの種類（Credential のキータイプ）で
> あって置き場ではないため、マイグレーション 0018 でキータイププリセットへ移した。

プリセットは `packages/db/src/seeds/` に定義し `pnpm db:seed` で投入する（credential-presets と同じ流儀）。

---

## 5. ビジネスロジック

Credential 側（spec-credential-service-keytype.md §5）と同じルールを踏襲する。差分のみ記載。

### 5.1 プリセットの有効化 / 無効化 / カスタム追加・削除

Credential 側 §5.1〜5.5・§5.7 と同一（テーブル名を location_* に読み替え）。
実装は `packages/db/src/services/location-config-service.ts` として credential-config-service と対で配置する。

### 5.2 インテグレーション連携（自動有効化）

インテグレーション（GitHub / AWS / Google Cloud）作成時、既存の Credential サービス自動有効化に加えて
**対応する Location サービスプリセットも自動有効化**する。スキャナ実行時にも冪等に呼び出す
（credential 側の `autoActivateForIntegration` と同じ呼び出し箇所に追加）。

### 5.3 スキャナの解決

スキャナは Location 書き込み時に `resolveLocationType(organizationId, presetKey)` で
`{ serviceId, typeId }` を解決する（`location_types.key` で検索）。解決できない場合は
自動有効化を試みてから再解決し、それでも失敗する場合はその Location をスキップして警告ログを出す
（credential 側の resolveServiceKeyType 失敗時と同じ方針）。

### 5.4 手動 Location の作成

1. `serviceId` / `typeId` を必須で受け取る（従来の `integrationType` enum は廃止）
2. サービス / タイプの組織スコープと親子整合性を検証する
3. `integration_id = NULL` で INSERT する。**Manual インテグレーションの取得・作成処理は削除する**
4. 一意性は `(organization_id, service_id, identifier)` で検証し、重複時は 409

---

## 6. API 設計

### 6.1 Settings API（新規・credential 側と対）

| メソッド | パス | 必要権限 | 概要 |
|---|---|---|---|
| `GET` | `/api/settings/location-service-presets` | （認証のみ） | プリセット一覧（有効化状態付き） |
| `POST` | `/api/settings/location-services/activate-preset` | `settings:create` | プリセット有効化 |
| `POST` | `/api/settings/location-services/deactivate-preset` | `settings:delete` | プリセット無効化 |
| `GET` | `/api/settings/location-services` | （認証のみ） | 組織の有効サービス一覧（タイプ含む） |
| `POST` | `/api/settings/location-services` | `settings:create` | カスタムサービス作成 |
| `PATCH` | `/api/settings/location-services/:id` | `settings:update` | カスタムサービス名変更 |
| `DELETE` | `/api/settings/location-services/:id` | `settings:delete` | カスタムサービス削除 |
| `POST` | `/api/settings/location-services/:serviceId/types` | `settings:create` | カスタムタイプ追加 |
| `DELETE` | `/api/settings/location-services/:serviceId/types/:typeId` | `settings:delete` | カスタムタイプ削除 |

リクエスト / レスポンス形式は credential 側 `/api/settings/services` 系と同一構造
（icon は Location サービスでは扱わない）。

### 6.2 選択肢 API（新規）

`GET /api/location-options` — 手動 Location 作成フォーム用。active なサービスと配下タイプを返す。

```json
{
  "services": [
    {
      "id": "lsvc_xxx",
      "name": "GitHub",
      "isPreset": true,
      "types": [{ "id": "ltype_xxx", "name": "Repository Secret" }]
    },
    {
      "id": "lsvc_yyy",
      "name": "社内 Vault",
      "isPreset": false,
      "types": [{ "id": "ltype_yyy", "name": "KV エントリ" }]
    }
  ]
}
```

### 6.3 既存 API の変更

| API | 変更内容 |
|---|---|
| `POST /api/inventory/locations` | `integrationType` を削除し `serviceId` / `typeId` を必須で受け取る |
| `POST /api/inventory/credentials/:credentialId/manual-locations` | 同上 |
| `GET /api/inventory/locations` | レスポンス各行の `integrationType` / `locationType` を `service: { id, name }` / `type: { id, name }` に置き換え。フィルタ `integration` → `serviceId` |
| `GET /api/inventory/:nhiId` ほか Location を返す API | 同様に `service` / `type` オブジェクトを返す |
| `GET /api/internal/locations/:locationId`（Slack Enrichment 用） | サービス名・タイプ名を表示名として返す |
| `GET /api/integrations` | 変更なし（`manual` 行自体がなくなるため。防御的に `type != 'manual'` は入れない） |

---

## 7. UI 設計

### 7.1 Settings ページ

`/settings/services`（Credential サービス管理）と対になる **`/settings/location-services`** を追加し、
Settings 配下をタブで切り替える（「Credential サービス」/「Location サービス」）。
画面構成は credential 側と同一: プリセット一覧（有効化トグル）+ カスタムサービス追加 + サービスごとのタイプ管理。

### 7.2 手動 Location 作成フォーム

`create-location-dialog` / `add-location-dialog` の「インテグレーション」select
（github / aws / gcp / other の 4 択）を廃止し、`GET /api/location-options` による
**サービス → タイプのカスケード選択**に置き換える。

```
サービス *   [GitHub ▼]        ← active な location_services
タイプ *     [Repository Secret ▼] ← 選択したサービスのタイプに絞り込み
識別子 *     [SECRET_NAME]
Note        [メモ（任意）]
```

**カスタムサービス / タイプのインライン作成**:

- サービス select の末尾に「+ 新しいサービスを追加」を表示。選択するとダイアログ内で
  サービス名を入力でき、`POST /api/settings/location-services` を呼んで作成 → 作成した
  サービスを自動選択する
- タイプ select も同様に「+ 新しいタイプを追加」から
  `POST /api/settings/location-services/:serviceId/types` で即時作成できる
- 権限は Settings API と同一（`settings:create`）。権限のないユーザーには追加オプションを
  表示しない（API 側でも従来どおり 403）
- Settings 画面での事前作成も引き続き可能（インライン作成は同じ API を呼ぶ薄い UI であり、
  ビジネスロジックの分岐は生まない）

### 7.2.1 Credential 作成ダイアログへの波及

Credential 側の作成ダイアログ（サービス / キータイプ選択）にも同じインライン作成 UI を導入する。
呼び出す API は既存の `POST /api/settings/services` / `POST /api/settings/services/:serviceId/key-types`
で、新規 API は不要。権限の扱いも上記と同一。

### 7.3 Integrations 画面

変更なし。`manual` 行がデータごと消えるため「Manual」カードは表示されなくなる。

### 7.4 Inventory

- Location テーブルの「インテグレーション」列 → 「サービス」列（サービス名を表示。`INTEGRATION_LABELS` の
  ハードコードマッピングは廃止し、DB のサービス名をそのまま表示）
- タイプ列はタイプ名を表示
- フィルタ「インテグレーション」→「サービス」（active な location_services から選択肢を生成）
- 手動 Location は従来どおり一覧に表示される（integration_id が NULL でも動作に影響しないこと）

### 7.5 Slack 通知・Inbox 表示

Location の表示ラベル（`slack-messages.ts` / `task-row` 等）は `integrationType` のラベルマッピングを
サービス名・タイプ名の直接表示に置き換える。

---

## 8. マイグレーション

pre-production（staging のみ）前提の一括移行。1 マイグレーションファイル内で順に実行する。

1. 新規 4 テーブルを作成
2. プリセット（§4）をグローバルテーブルへ投入（seed と重複しないよう `WHERE NOT EXISTS` で冪等に）
3. **組織ごとの backfill**:
   a. `identity_locations` に現れる `integration_type` に対応するプリセットサービスを各組織で有効化
      （`location_services` + `location_types` に複製）
   b. スキャナ由来行: `location_type` 文字列 = `location_types.key` で `service_id` / `type_id` を解決して埋める
   c. 手動行（`location_type = 'manual'`）: `integration_type` に対応するサービスに割当て、
      各サービス配下にカスタムタイプ **「Manual」** を作成して `type_id` に設定。
      `integration_type = 'other'` の行は組織カスタムサービス **「Other」** を作成して割当てる
4. `service_id` / `type_id` に NOT NULL 制約を付与し、旧カラム `integration_type` / `location_type` を DROP
5. 一意インデックスを張り替え（§3.2）
6. `integration_id` を nullable 化 → `type = 'manual'` のインテグレーションに紐づく行の `integration_id` を NULL に更新 → `integrations` から `type = 'manual'` 行を DELETE

各ステップはスクラッチの PostgreSQL 16 で、手動 Location・スキャナ Location 混在データを投入した上で検証すること。

### デプロイ時の注意（非互換カットオーバー）

このマイグレーションは `integration_type` / `location_type` カラムの DROP と internal API の
レスポンス形式変更を含む **expand-contract を経ない一括切替**である。`deploy-staging.yml` が
ビルド・デプロイするのは web / migration イメージのみのため、以下を**マイグレーション実行と
同時に**行うこと：

- **scanner Cloud Run Job のイメージ再デプロイ**（旧イメージは削除済みカラムへの INSERT で全スキャン失敗する）
- **slack-app のイメージ再デプロイ**（internal API の `integrationType` → `serviceName` リネームにより旧イメージは undefined を表示する）

staging は pre-production 前提のためこの運用で許容するが、本番導入時（Phase 10-B 以降）に
同種の変更を行う場合は expand-contract（新旧カラム並行 → 切替 → 削除の 3 リリース）に分割すること。

---

## 9. 監査ログ

credential 側の `credential_service.*` アクションと対で追加する。

```typescript
RESOURCE_TYPES.LOCATION_SERVICE = 'location_service'

AUDIT_ACTIONS = {
  LOCATION_SERVICE_PRESET_ACTIVATE: 'location_service.preset_activate',
  LOCATION_SERVICE_PRESET_DEACTIVATE: 'location_service.preset_deactivate',
  LOCATION_CUSTOM_SERVICE_CREATE: 'location_service.custom_create',
  LOCATION_CUSTOM_SERVICE_UPDATE: 'location_service.custom_update',
  LOCATION_CUSTOM_SERVICE_DELETE: 'location_service.custom_delete',
  LOCATION_CUSTOM_TYPE_CREATE: 'location_service.type_create',
  LOCATION_CUSTOM_TYPE_DELETE: 'location_service.type_delete',
}
```

---

## 10. 影響範囲まとめ

### 新規作成

- `packages/db/src/schema/location-service-presets.ts` / `location-type-presets.ts` / `location-services.ts` / `location-types.ts`
- `packages/db/src/services/location-config-service.ts`（+ テスト）
- `packages/db/src/seeds/location-presets.ts`
- `apps/web/src/app/api/settings/location-*` 系 Route Handler（+ テスト）
- `apps/web/src/app/api/location-options/route.ts`
- `/settings/location-services` 画面 + Storybook

### 変更

- `identity_locations` スキーマ（§3.2）+ マイグレーション
- `createManualLocation`（manual インテグレーション処理の削除、serviceId/typeId 受け取り）
- `jobs/scanner`（github.ts / gcp.ts: Location 書き込み時の解決、自動有効化呼び出し）
- Inventory の Location 一覧 / 詳細 / フィルタ / 作成 Dialog（サービス / タイプのインライン作成 UI を含む）
- Credential 作成ダイアログ（サービス / キータイプのインライン作成 UI を追加。§7.2.1）
- `slack-messages.ts` / Inbox の Location 表示ラベル
- `packages/shared` の `LocationType` / `IntegrationType` 型（`other` の削除・見直し）

### 影響なし

- Credential のサービス / キータイプの API・スキーマ（ダイアログ UI のみ変更）
- ノート機能
- risks / inbox_items のスキーマ

---

## 11. 決定事項・未決事項

| # | 論点 | 結論 |
|---|---|---|
| 1 | カスタムサービス / タイプのインライン作成 | **決定**: 作成ダイアログから即時作成できるようにする（§7.2）。Credential 側の作成ダイアログにも同時導入する（§7.2.1）。権限は Settings API と同一（`settings:create`）で、権限のないユーザーには追加オプションを表示しない |
| 2 | `path` カラムの扱い | **暫定**: スキャナ専用のまま（手動 Location は空文字）。`path` はスキャナが書き込む階層的な所在パス（GitHub: `org/repo/env`、GCP: `project/secret名`）で、Location 詳細・一覧・Slack DM の表示に使用される。手動 Location は identifier + note で所在を表現できるため入力欄は設けない |
| 3 | プリセットタイプの表示名 | **決定**: 英語（Repository Secret 等。スキャン対象の公式名称に合わせる） |
| 4 | Credential 側 resolve の name ベース解決 | 本仕様のスコープ外。将来の統一課題として記録 |
