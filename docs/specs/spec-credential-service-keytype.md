# 仕様書: Credential にサービス + キータイプを設定できるようにする

> GitHub Issue: #67
> ステータス: 実装済み。その後 [spec-unified-service.md](spec-unified-service.md) で Location のサービス定義と統合したため、**テーブル名・API・画面は同仕様を正とする**。本書は当初の設計の記録として残す
> 最終更新: 2026-12-26

## 1. 背景と目的

### 現状の問題

- `identity_credentials` テーブルの `serviceName` と `keyType` は自由テキスト（varchar）
- Web UI と Slack App で異なる keyType 選択肢がハードコードされている
  - Web: `pat`, `access_key`, `service_account`, `api_key`, `deploy_key`, `oauth_token`, `ssh_key`
  - Slack: `api_key`, `iam_access_key`, `service_account_key`, `webhook_secret`, `other`
- サービスとキータイプの関係性が管理されていない（例: Google Cloud の credential に `pat` を設定できてしまう）
- 組織ごとに使いたいサービス・キータイプをカスタマイズできない

### 目的

- **サービス → キータイプの階層構造**を導入し、サービスが決まるとキータイプの選択肢が自動で絞り込まれるようにする
- DB レベルの FK 制約でデータ不整合を防止する
- プリセット（GitHub, Google Cloud 等）を用意しつつ、カスタムのサービス・キータイプも追加できる柔軟性を持たせる

## 2. 概要

```
[グローバルプリセット]          [組織ごとのデータ]

┌──────────────────┐   有効化   ┌──────────────────┐
│ Service Presets  │ ────────→ │ Credential       │
│ (GitHub, Google Cloud..) │           │ Services         │ ← カスタム追加も可能
└──────────────────┘           └──────────────────┘
        │                              │
        ▼                              ▼
┌──────────────────┐   有効化   ┌──────────────────┐
│ Key Type Presets │ ────────→ │ Credential       │
│ (PAT, SA key..) │           │ Key Types        │ ← カスタム追加も可能
└──────────────────┘           └──────────────────┘
                                       │
                                       ▼ FK参照
                              ┌──────────────────┐
                              │ Identity         │
                              │ Credentials      │
                              └──────────────────┘
```

### 用語定義

| 用語 | 説明 |
|---|---|
| **サービス (Service)** | 認証情報が利用される外部サービス（例: GitHub, Google Cloud, Stripe） |
| **キータイプ (Key Type)** | サービス内での認証情報の種類（例: PAT (classic), SA key） |
| **プリセット (Preset)** | システムが提供する定義済みのサービス・キータイプ。編集・削除不可 |
| **カスタム (Custom)** | 組織の管理者が独自に追加したサービス・キータイプ。編集・削除可 |
| **有効化 (Activate)** | プリセットを組織で利用可能にすること |

## 3. データモデル

### 3.1 新規テーブル

#### `credential_service_presets`（グローバル・プリセットサービス定義）

システム全体で共有されるサービスのプリセット定義。

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `id` | varchar(36) | PK | CUID2 |
| `name` | varchar(100) | NOT NULL, UNIQUE | サービス名（例: "GitHub"） |
| `icon_url` | varchar(2048) | NULL | プリセットアイコンの画像URL |
| `integration_type` | varchar(50) | NULL | 対応する integrationType（"github" / "gcp" / "aws"）。インテグレーション設定時の自動有効化に使用 |
| `display_order` | integer | NOT NULL, DEFAULT 0 | 表示順 |
| `created_at` | timestamp | NOT NULL, DEFAULT now() | |
| `updated_at` | timestamp | NOT NULL, DEFAULT now() | |

#### `credential_key_type_presets`（グローバル・プリセットキータイプ定義）

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `id` | varchar(36) | PK | CUID2 |
| `service_preset_id` | varchar(36) | NOT NULL, FK → credential_service_presets | 親サービスプリセット |
| `name` | varchar(100) | NOT NULL | キータイプ名（例: "PAT (classic)"） |
| `display_order` | integer | NOT NULL, DEFAULT 0 | 表示順 |
| `created_at` | timestamp | NOT NULL, DEFAULT now() | |
| `updated_at` | timestamp | NOT NULL, DEFAULT now() | |

- **UNIQUE**: `(service_preset_id, name)`

#### `credential_services`（組織ごとのサービス）

プリセットの有効化結果、およびカスタムサービスを保持する。

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `id` | varchar(36) | PK | CUID2 |
| `organization_id` | varchar(36) | NOT NULL, FK → organizations | |
| `preset_id` | varchar(36) | NULL, FK → credential_service_presets | プリセット由来の場合にセット。カスタムの場合は NULL |
| `name` | varchar(100) | NOT NULL | サービス名。プリセット有効化時はプリセット名をコピー |
| `icon_url` | varchar(2048) | NULL | サービスアイコンの画像URL。プリセット有効化時はプリセットからコピー。カスタムサービスではユーザーがアップロード（任意） |
| `is_active` | boolean | NOT NULL, DEFAULT true | 無効化時に false |
| `created_at` | timestamp | NOT NULL, DEFAULT now() | |
| `updated_at` | timestamp | NOT NULL, DEFAULT now() | |

- **UNIQUE**: `(organization_id, preset_id)` — 同一プリセットの二重有効化を防止（preset_id が NULL でない場合のみ）
- **UNIQUE**: `(organization_id, name)` — 同一組織内で同名のサービスを防止

#### `credential_key_types`（組織ごとのキータイプ）

| カラム | 型 | 制約 | 説明 |
|---|---|---|---|
| `id` | varchar(36) | PK | CUID2 |
| `service_id` | varchar(36) | NOT NULL, FK → credential_services (ON DELETE CASCADE) | 親サービス |
| `preset_id` | varchar(36) | NULL, FK → credential_key_type_presets | プリセット由来の場合にセット |
| `name` | varchar(100) | NOT NULL | キータイプ名 |
| `created_at` | timestamp | NOT NULL, DEFAULT now() | |
| `updated_at` | timestamp | NOT NULL, DEFAULT now() | |

- **UNIQUE**: `(service_id, preset_id)` — 同一サービス内でプリセットの二重登録を防止（preset_id が NULL でない場合のみ）
- **UNIQUE**: `(service_id, name)` — 同一サービス内で同名のキータイプを防止

### 3.2 既存テーブル変更

#### `identity_credentials`

| 変更 | カラム | 型 | 説明 |
|---|---|---|---|
| **削除** | `service_name` | varchar(200) | 自由テキストのサービス名 |
| **削除** | `key_type` | varchar(50) | 自由テキストのキータイプ |
| **追加** | `service_id` | varchar(36), NOT NULL, FK → credential_services | サービスへの参照 |
| **追加** | `key_type_id` | varchar(36), NOT NULL, FK → credential_key_types | キータイプへの参照 |

**アプリケーション層バリデーション**: `key_type_id` が参照する `credential_key_types.service_id` が `service_id` と一致することを、INSERT/UPDATE 時にサービス層で検証する。

### 3.3 ER図

```
credential_service_presets (global)
  │ 1
  │
  │ N
credential_key_type_presets (global)


credential_service_presets ─ ─ ─ preset_id ─ ─ ─ credential_services (per-org)
                                                   │ 1
                                                   │
                                                   │ N
credential_key_type_presets ─ ─ ─ preset_id ─ ─ ─ credential_key_types (per-org)
                                                   │
                                                   │ FK (key_type_id)
                                                   ▼
                                              identity_credentials
                                                   ▲
                                                   │ FK (service_id)
                                                   │
                                              credential_services
```

## 4. プリセット一覧

> **Note**: 具体的なプリセット内容は実装時に確定する。以下は例。

| サービス | integrationType | キータイプ |
|---|---|---|
| GitHub | github | PAT (classic), PAT (fine-grained), GitHub App Private Key, Deploy Key |
| Google Cloud | gcp | Service Account Key, API Key |
| AWS | aws | IAM Access Key, Secrets Manager |
| Slack | — | Bot Token, User Token, Webhook URL |
| Stripe | — | Secret Key, Publishable Key, Webhook Secret |

プリセットは `packages/db/src/seed/` に定義し、`pnpm db:seed` で投入する。

## 5. ビジネスロジック

### 5.1 プリセットの有効化

**トリガー**: Settings UI からの手動操作、またはインテグレーション設定時の自動有効化。

**処理（トランザクション内）**:

1. `credential_service_presets` から対象プリセットを取得
2. `credential_services` に行を INSERT（`preset_id` をセット、`name` と `icon_url` をプリセットからコピー）
3. 対象プリセットの全 `credential_key_type_presets` を取得
4. 各キータイプについて `credential_key_types` に行を INSERT（`preset_id` をセット、`name` をコピー）
5. 監査ログを記録

### 5.2 プリセットの無効化

**トリガー**: Settings UI からの手動操作。

**処理**:

1. 対象サービスの `credential_key_types` を参照している `identity_credentials` が存在するか確認
2. **存在する場合**: エラーを返す（「このサービスは N 件の credential で使用されています。先に credential のサービスを変更してください」）
3. **存在しない場合**: `credential_services.is_active` を `false` に更新。関連する `credential_key_types` はそのまま残す（再有効化時に復元）
4. 監査ログを記録

### 5.3 カスタムサービスの追加

**処理**:

1. `name` の重複チェック（`credential_services` 内の同一組織）
2. `credential_services` に行を INSERT（`preset_id = NULL`）
3. 監査ログを記録

### 5.4 カスタムキータイプの追加

**処理**:

1. 親サービスの存在確認と `is_active` チェック
2. `name` の重複チェック（同一サービス内）
3. `credential_key_types` に行を INSERT（`preset_id = NULL`）
4. 監査ログを記録

### 5.5 カスタムサービス/キータイプの削除

- プリセット由来（`preset_id` が NOT NULL）の場合は削除不可
- `identity_credentials` から参照されている場合は削除不可（FK 制約 + アプリ層でのわかりやすいエラーメッセージ）
- カスタムかつ未参照の場合のみ削除可能

### 5.6 インテグレーション連携（自動有効化）

**トリガー**: インテグレーション（GitHub / Google Cloud / AWS）が新規に作成されたとき。

**処理**:

1. 作成されたインテグレーションの `type` に対応する `credential_service_presets`（`integration_type` が一致するもの）を検索
2. 該当するプリセットが存在し、かつ組織でまだ有効化されていない場合 → 自動的にプリセット有効化処理（5.1）を実行
3. 既に有効化済みの場合はスキップ

**インテグレーション削除時**: プリセットの自動無効化は**行わない**。credential が紐付いている可能性があるため、手動で無効化を判断する。

### 5.7 プリセットキータイプの不変性

プリセット由来のキータイプ（`credential_key_types.preset_id` が NOT NULL）に対して:

- **編集不可**: name の変更を拒否
- **削除不可**: 削除を拒否
- カスタムキータイプの追加は許容（同一サービス内に共存可能）

## 6. API 設計

### 6.1 Settings API（新規）

#### `GET /api/settings/service-presets`

利用可能なプリセット一覧を取得。有効化済みかどうかのステータスを含む。

**レスポンス**:
```json
{
  "presets": [
    {
      "id": "preset-github",
      "name": "GitHub",
      "iconUrl": "https://storage.example.com/presets/github.svg",
      "integrationType": "github",
      "isActivated": true,
      "keyTypes": [
        { "id": "preset-pat-classic", "name": "PAT (classic)" },
        { "id": "preset-pat-fg", "name": "PAT (fine-grained)" }
      ]
    }
  ]
}
```

#### `POST /api/settings/services/activate-preset`

プリセットサービスを有効化する。

**リクエスト**:
```json
{ "presetId": "preset-github" }
```

#### `POST /api/settings/services/deactivate-preset`

プリセットサービスを無効化する。使用中の credential がある場合は 409 Conflict。

**リクエスト**:
```json
{ "serviceId": "org-service-xxx" }
```

#### `GET /api/settings/services`

組織のサービス一覧（有効なもの）を取得。

**レスポンス**:
```json
{
  "services": [
    {
      "id": "org-service-xxx",
      "name": "GitHub",
      "iconUrl": "https://storage.example.com/presets/github.svg",
      "isPreset": true,
      "isActive": true,
      "keyTypes": [
        { "id": "kt-xxx", "name": "PAT (classic)", "isPreset": true },
        { "id": "kt-yyy", "name": "カスタムキー", "isPreset": false }
      ]
    }
  ]
}
```

#### `POST /api/settings/services`

カスタムサービスを追加する。

**リクエスト**:
```json
{ "name": "Stripe" }
```

アイコンは別途画像アップロード API で設定する（後述）。

#### `PATCH /api/settings/services/:id`

カスタムサービスを更新する。プリセット由来の場合は 400。

**リクエスト**:
```json
{ "name": "Stripe Inc." }
```

#### `POST /api/settings/services/:id/icon`

サービスのアイコン画像をアップロードする。カスタムサービスのみ（プリセットは変更不可）。

- **Content-Type**: `multipart/form-data`
- **フィールド**: `icon` — 画像ファイル（PNG / SVG / JPEG、最大 512KB）
- アップロードされた画像は Cloud Storage に保存し、`credential_services.icon_url` を更新
- 既存のアイコンがある場合は上書き

#### `DELETE /api/settings/services/:id/icon`

カスタムサービスのアイコンを削除する。`icon_url` を NULL に更新。

#### `DELETE /api/settings/services/:id`

カスタムサービスを削除する。プリセット由来の場合は 400。使用中の場合は 409。

#### `POST /api/settings/services/:serviceId/key-types`

サービスにカスタムキータイプを追加する。

**リクエスト**:
```json
{ "name": "Webhook Secret" }
```

#### `DELETE /api/settings/services/:serviceId/key-types/:keyTypeId`

カスタムキータイプを削除する。プリセット由来の場合は 400。使用中の場合は 409。

### 6.2 既存 API の変更

#### Credential 作成 API (`POST /api/inventory/credentials`)

**Before**:
```json
{ "serviceName": "GitHub Actions CI/CD", "keyType": "pat", ... }
```

**After**:
```json
{ "serviceId": "org-service-xxx", "keyTypeId": "kt-xxx", ... }
```

#### Credential 更新 API (`PATCH /api/inventory/credentials/:id`)

同上。`serviceName` → `serviceId`、`keyType` → `keyTypeId`。

#### Enrichment API (`POST /api/internal/enrichment`, `PATCH /api/inventory/:nhiId`)

同上。credential オブジェクト内の `serviceName` → `serviceId`、`keyType` → `keyTypeId`。

#### Credential 取得 API（レスポンス）

レスポンスに `service` と `keyType` のオブジェクトを含める:

```json
{
  "id": "cred-xxx",
  "service": { "id": "org-service-xxx", "name": "GitHub", "iconUrl": "https://storage.example.com/presets/github.svg" },
  "keyType": { "id": "kt-xxx", "name": "PAT (classic)" },
  ...
}
```

### 6.3 サービス/キータイプ選択用 API

Credential 作成・編集フォームで使用する選択肢を取得する API。

#### `GET /api/credential-options`

有効なサービスとそのキータイプ一覧を返す。

**レスポンス**:
```json
{
  "services": [
    {
      "id": "org-service-xxx",
      "name": "GitHub",
      "iconUrl": "https://storage.example.com/presets/github.svg",
      "keyTypes": [
        { "id": "kt-xxx", "name": "PAT (classic)" },
        { "id": "kt-yyy", "name": "PAT (fine-grained)" }
      ]
    }
  ]
}
```

## 7. UI 設計

### 7.1 Settings ページ（新規）

**パス**: `/settings/services`

#### レイアウト

```
┌─────────────────────────────────────────────────────┐
│ Settings > サービス・キータイプ管理                      │
├─────────────────────────────────────────────────────┤
│                                                     │
│ ■ 有効なサービス       [+ カスタムサービスを追加]      │
│ ┌─────────────────────────────────────────────────┐ │
│ │ GitHub              キータイプ 4 件    [管理]    │ │
│ │ Google Cloud        キータイプ 2 件    [管理]    │ │
│ │ 社内ポータル (カスタム)  キータイプ 2 件  [管理]    │ │
│ └─────────────────────────────────────────────────┘ │
│                                                     │
│ ■ プリセットから追加                                   │
│ ┌─────────────────────────────────────────────────┐ │
│ │ OpenAI              キータイプ 4 件  [有効化する] │ │
│ │ Notion              キータイプ 3 件  [有効化する] │ │
│ └─────────────────────────────────────────────────┘ │
│                                                     │
└─────────────────────────────────────────────────────┘
```

- プリセットは定義の順、カスタムサービスはその後に名前の順で並べる
- 「プリセットから追加」は、有効にしていないプリセットだけを出す。`settings:create` の権限がない人と、すべて有効にした組織には出さない
- 有効にした行は、画面を開き直すまでその場にも残し、「有効にしました」と示す（一覧の間を移って見失わないようにするため）

#### サービス詳細（管理画面）

```
┌─────────────────────────────────────────────────────┐
│ Settings > サービス・キータイプ管理 > GitHub            │
├─────────────────────────────────────────────────────┤
│                                                     │
│ ■ プリセットキータイプ（編集・削除不可）                 │
│ ┌─────────────────────────────────────────────────┐ │
│ │ PAT (classic)                                   │ │
│ │ PAT (fine-grained)                              │ │
│ │ GitHub App Private Key                          │ │
│ │ Deploy Key                                      │ │
│ └─────────────────────────────────────────────────┘ │
│                                                     │
│ ■ カスタムキータイプ            [+ キータイプを追加]    │
│ ┌─────────────────────────────────────────────────┐ │
│ │ Webhook Secret                          [削除]  │ │
│ └─────────────────────────────────────────────────┘ │
│                                                     │
│ ┌─────────────────────────────────────────────────┐ │
│ │ [プリセットを無効化]                    ← 赤ボタン │ │
│ │ ※ 使用中の credential がある場合は無効化できません  │ │
│ └─────────────────────────────────────────────────┘ │
│                                                     │
└─────────────────────────────────────────────────────┘
```

### 7.2 Credential 作成・編集フォーム

**変更前**: `serviceName` が自由テキスト入力、`keyType` がハードコードされたセレクトボックス。

**変更後**: 2段階のセレクトボックス。

```
┌──────────────────────────────────┐
│ サービス     [🐙 ▼ GitHub     ]  │  ← credential_services から選択（アイコン付き）
│ キータイプ   [▼ PAT (classic) ]  │  ← 選択したサービスの credential_key_types から選択
│ 用途         [________________]  │
│ ...                              │
└──────────────────────────────────┘
```

- サービス選択 → キータイプの選択肢が動的に変わる
- サービスが未選択の場合、キータイプは選択不可（disabled）

### 7.3 Enrichment フォーム

Credential 作成フォームと同様の変更を適用。`serviceName` テキスト入力 → サービスセレクト、`keyType` セレクト → 動的キータイプセレクト。

## 8. Slack App への影響

### 8.1 Enrichment モーダルの変更

現在のハードコードされた `KEY_TYPE_OPTIONS` を廃止し、動的に取得する。

**変更内容**:

1. モーダル表示時に Web API (`GET /api/credential-options`) からサービス一覧を取得
2. サービス選択は `static_select` で表示
3. サービス選択変更時に `block_actions` イベントを受け取り、`views.update` でキータイプ選択肢を更新
4. サブミット時は `serviceId` と `keyTypeId` を送信

### 8.2 Internal Enrichment API の変更

`POST /api/internal/enrichment` のリクエストボディを `serviceName`/`keyType` から `serviceId`/`keyTypeId` に変更。

## 9. マイグレーション

### 9.1 DB マイグレーション

本番データが存在しないため、シンプルなスキーマ変更のみ:

1. 新規4テーブルを作成（`credential_service_presets`, `credential_key_type_presets`, `credential_services`, `credential_key_types`）
2. `identity_credentials` テーブルから `service_name` と `key_type` カラムを削除
3. `identity_credentials` テーブルに `service_id` と `key_type_id` カラムを追加（FK 付き）

### 9.2 シードデータ

`pnpm db:seed` でプリセットデータを投入:

1. `credential_service_presets` にサービスプリセットを INSERT
2. `credential_key_type_presets` にキータイププリセットを INSERT

## 10. 影響範囲まとめ

### 新規作成

| ファイル/ディレクトリ | 内容 |
|---|---|
| `packages/db/src/schema/credential-service-presets.ts` | プリセットサービス テーブル定義 |
| `packages/db/src/schema/credential-key-type-presets.ts` | プリセットキータイプ テーブル定義 |
| `packages/db/src/schema/credential-services.ts` | 組織サービス テーブル定義 |
| `packages/db/src/schema/credential-key-types.ts` | 組織キータイプ テーブル定義 |
| `packages/db/src/services/credential-config-service.ts` | サービス・キータイプ管理のサービス層 |
| `packages/db/src/seed/credential-presets.ts` | プリセットシードデータ |
| `apps/web/src/app/(dashboard)/settings/services/` | Settings UI |
| `apps/web/src/app/api/settings/services/` | Settings API |
| `apps/web/src/app/api/credential-options/` | 選択肢取得 API |

### 変更

| ファイル | 変更内容 |
|---|---|
| `packages/db/src/schema/identity-credentials.ts` | `serviceName`/`keyType` → `serviceId`/`keyTypeId` |
| `packages/db/src/services/credential-service.ts` | FK 参照に合わせた CRUD 変更 |
| `packages/db/src/services/enrichment-service.ts` | `serviceName`/`keyType` → `serviceId`/`keyTypeId` |
| `packages/shared/src/types.ts` | `KeyType` 型の見直し |
| `apps/web/src/lib/schemas.ts` | バリデーションスキーマ変更 |
| `apps/web/src/lib/constants.ts` | `KEY_TYPE_OPTIONS` 廃止 |
| `apps/web/src/app/(dashboard)/inventory/components/create-credential-dialog.tsx` | セレクトボックス化 |
| `apps/web/src/app/(dashboard)/inventory/credentials/[credentialId]/components/credential-edit-form.tsx` | 同上 |
| `apps/web/src/app/(dashboard)/inventory/[nhiId]/components/enrichment-form.tsx` | 同上 |
| `apps/web/src/app/api/inventory/credentials/route.ts` | リクエスト/レスポンス変更 |
| `apps/web/src/app/api/inventory/credentials/[credentialId]/route.ts` | 同上 |
| `apps/web/src/app/api/inventory/[nhiId]/route.ts` | 同上 |
| `apps/web/src/app/api/internal/enrichment/route.ts` | 同上 |
| `apps/slack-app/src/views/enrichment-modal.ts` | 動的選択肢化 |
| `apps/slack-app/src/handlers/enrichment-submit.ts` | `serviceId`/`keyTypeId` 送信 |

### 監査ログ

以下のアクションを `audit-log-constants.ts` に追加:

- `SERVICE_PRESET_ACTIVATE` — プリセットサービス有効化
- `SERVICE_PRESET_DEACTIVATE` — プリセットサービス無効化
- `CUSTOM_SERVICE_CREATE` — カスタムサービス作成
- `CUSTOM_SERVICE_DELETE` — カスタムサービス削除
- `CUSTOM_KEY_TYPE_CREATE` — カスタムキータイプ作成
- `CUSTOM_KEY_TYPE_DELETE` — カスタムキータイプ削除

## 11. 未決事項

- [ ] プリセットのサービス・キータイプの具体的な一覧（Section 4）
- [ ] Settings ページのナビゲーション構成（既存のナビゲーションにどう組み込むか）
- [ ] アイコン画像の保存先（Cloud Storage のバケット構成、パス規則）
- [ ] プリセットアイコン画像のホスティング方法（アプリにバンドル or Cloud Storage に配置）
