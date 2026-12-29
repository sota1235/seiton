# 仕様書: サービス定義の Credential / Location 統合

> ステータス: Implemented（マイグレーション 0017 はスクラッチ DB で検証済み）
> 最終更新: 2026-08-13
> 前提: `docs/specs/spec-credential-service-keytype.md`（#67）、`docs/specs/spec-location-service-type.md`（Phase 12）
> 決定の理由: [ADR 002](../adr/002-unify-service-definitions.md)

## 1. 背景と目的

### 現状の問題

Phase 12 で Location にもサービス / タイプの階層構造を導入したが、サービス定義が
Credential 用（`credential_services`）と Location 用（`location_services`）で**完全に分離**している。

実運用では同じサービスが両方の顔を持つ：

- ある SaaS X について、**SaaS X にアクセスするための API key**（→ Credential のサービスとして SaaS X）を管理したい
- 同時に、外部サービス連携のために **SaaS X の設定画面に別サービスの API key を設置**する（→ Location のサービスとして SaaS X）こともある

現状はこれを実現するには「SaaS X」というカスタムサービスを Credential 側と Location 側で
**二重に登録**する必要があり、名前の揺れ・管理の重複が発生する。プリセットも GitHub /
Google Cloud / AWS が両側に重複定義されている。

### 目的

- **サービスを Credential / Location 共有の単一エンティティに統合**する
- 1 つのサービスが「キータイプ（Credential 用）」と「ロケーションタイプ（Location 用）」の
  両方を持てるようにする
- プリセット・組織カスタム・有効化・自動有効化のライフサイクルを一本化する

### 非目標

- キータイプとロケーションタイプの統合（役割が違うため別エンティティのまま）
- スキャナの検知種別の変更（`location_types.key` による解決は現状のまま）

---

## 2. 概要

```
[グローバルプリセット]                  [組織ごとのデータ]

┌────────────────────┐    有効化     ┌────────────────────┐
│ Service Presets    │ ──────────→  │ Services           │ ← カスタム追加も可能
│ (GitHub, AWS, ...) │              │ (GitHub, SaaS X …) │
└────────────────────┘              └────────────────────┘
   │              │                     │              │
   ▼              ▼                     ▼              ▼
┌──────────┐ ┌──────────────┐    ┌──────────┐ ┌──────────────┐
│ Key Type │ │ Location Type│    │ Credential│ │ Location     │
│ Presets  │ │ Presets      │    │ Key Types │ │ Types        │
└──────────┘ └──────────────┘    └──────────┘ └──────────────┘
                                       │              │
                                       ▼ FK           ▼ FK
                              ┌──────────────┐ ┌──────────────┐
                              │ Identity     │ │ Identity     │
                              │ Credentials  │ │ Locations    │
                              └──────────────┘ └──────────────┘
```

### 用語定義

| 用語 | 説明 |
|---|---|
| **サービス (Service)** | 外部サービスそのもの（例: GitHub, Stripe, 社内 Vault）。Credential の帰属先と Location の置き場の**両方**を表す共有エンティティ |
| **キータイプ (Key Type)** | そのサービスの認証情報の種類（例: PAT (classic)）。Credential 用 |
| **ロケーションタイプ (Location Type)** | そのサービス内の置き場の種類（例: Repository Secret, KV エントリ）。Location 用 |

サービスは**キータイプ 0 件・ロケーションタイプ 0 件でも存在できる**。
例: Slack プリセットは当初キータイプのみ、Slack にシークレットを置く運用が始まったら
カスタムロケーションタイプを追加すればよい。

---

## 3. データモデル

### 3.1 テーブル統合

| 統合前 | 統合後 |
|---|---|
| `credential_service_presets` + `location_service_presets` | **`service_presets`**（credential 側をリネームして正とする） |
| `credential_services` + `location_services` | **`services`**（credential 側をリネームして正とする） |
| `credential_key_type_presets` | 変更なし（FK 先が `service_presets` になる） |
| `location_type_presets` | `service_preset_id` の FK 先を `service_presets` に付け替え |
| `credential_key_types` | 変更なし（FK 先が `services` になる） |
| `location_types` | `service_id` の FK 先を `services` に付け替え |

`service_presets` / `services` のカラム構成は現行 `credential_service_presets` /
`credential_services` と同一（`icon_url` を含む）。`identity_credentials.service_id` と
`identity_locations.service_id` は**同じ `services` テーブル**を参照するようになる。

### 3.2 統合後のプリセット一覧

| サービス | integration_type | キータイプ | ロケーションタイプ（key） |
|---|---|---|---|
| GitHub | github | PAT (classic), PAT (fine-grained), GitHub App Private Key, Deploy Key | Repository Secret / `github_repo_secret`, Organization Secret / `github_org_secret`, Environment Secret / `github_env_secret`, Repository / `github_repo` |
| Google Cloud | gcp | Service Account Key, API Key | Secret Manager / `gcp_secret_manager` |
| AWS | aws | IAM Access Key | Secrets Manager / `aws_secrets_manager` |
| Slack | - | Bot Token, User Token, Webhook URL, App-Level Token, Signing Secret, Client Secret, Service Token | （なし） |
| Stripe | - | Secret Key, Publishable Key, Webhook Secret, Organization API Key | （なし） |
| Cloudflare | `cloudflare` | API Token, Account API Token, Global API Key, Origin CA Key, Access Service Token, Tunnel Token, Turnstile Secret Key | Workers Secret / `cloudflare_workers_secret`, Secrets Store / `cloudflare_secrets_store`, Pages Secret / `cloudflare_pages_secret` |
| Claude | `anthropic` | API Key, Admin API Key, Enterprise Admin API Key | （なし） |
| OpenAI | `openai` | Project API Key, Admin API Key, User API Key (legacy), Webhook Signing Secret | （なし） |
| 1Password | - | Service Account Token, Connect Token, Events API Token | Vault Item / `onepassword_vault_item` |
| Devin | `devin` | Service User API Key, Personal Access Token, Legacy API Key | Secret / `devin_secret` |
| Notion | - | Internal Integration Secret, OAuth Access Token, Personal Access Token | （なし） |
| Sentry | - | Organization Token, Service Account Token, Internal Integration Token, Personal Token, DSN | （なし） |
| Datadog | - | API Key, Application Key, Service Access Token, Personal Access Token, Client Token | （なし） |
| LaunchDarkly | - | SDK Key, Service Token, Personal Access Token, Relay Proxy Configuration Key, Mobile Key | （なし） |
| Zendesk | - | API Token, OAuth Access Token | （なし） |
| Braze | - | REST API Key, SDK Authentication Key, SDK API Key | （なし） |
| Netlify | - | Personal Access Token, OAuth Application Secret, Build Hook URL | （なし） |
| Elastic Cloud | - | Elastic Cloud API Key, Elasticsearch API Key, Fleet Enrollment Token | （なし） |
| Atlassian | - | API Token, Organization API Key, Service Account API Token, Service Account OAuth Credential, OAuth App Client Secret, Bitbucket Access Token | （なし） |
| Box | - | OAuth App Client Secret, JWT Private Key, App Token, Webhook Signature Key | （なし） |
| App Store Connect | - | Team API Key, Individual API Key, In-App Purchase Key, Primary Shared Secret, App-Specific Shared Secret, Webhook Secret | （なし） |
| SendGrid | - | API Key | （なし） |
| PagerDuty | - | General Access REST API Key, User Token REST API Key, Integration Key, OAuth App Client Secret, Webhook Signing Secret | （なし） |
| Apple Developer | - | APNs Auth Key, Sign in with Apple Key, Other Service Key, Development Certificate, Distribution Certificate, Developer ID Certificate, Push Services Certificate, Apple Pay Certificate, Pass Type ID Certificate, Enterprise Program API Key | （なし） |

---

## 4. ビジネスロジック

現行の credential-config-service / location-config-service を **`service-config-service.ts` に統合**する
（Phase 12 レビューで将来課題とした双子実装の解消を兼ねる）。

### 4.1 有効化 / 無効化

- **プリセット有効化**: サービス行を作成し、キータイププリセットと**ロケーションタイププリセットの両方**を組織にコピーする
- **無効化（IN_USE チェック）**: `identity_credentials`（該当サービスのキータイプを参照）**または**
  `identity_locations`（`service_id` 参照、soft-delete 除外）のどちらかで使用中ならエラー
- **再有効化 / 自動有効化時のタイプ補充**（Phase 12 で導入した自己修復）: キータイプと
  ロケーションタイプの両方を対象にする
- **自動有効化**: インテグレーション作成時・スキャン時の呼び出しが
  `autoActivateForIntegration` の **1 回に統一**される（現在は credential / location で 2 回呼んでいる）

### 4.2 カスタム CRUD

- カスタムサービスの作成・リネーム・削除は 1 系統に統合。削除は credential / location 両方の未使用が条件
- カスタムキータイプ / カスタムロケーションタイプの CRUD は現行どおり（親が共有 `services` になるだけ）

### 4.3 解決ロジック（スキャナ）

- `resolveServiceKeyType(orgId, serviceName, keyTypeName)`: 変更なし（参照先が `services` になる）
- `resolveLocationType(orgId, presetKey)`: 変更なし（`location_types.key` → JOIN 先が `services` になる）

---

## 5. API 設計

### 5.1 統合（location-services 系を廃止し services 系へ集約）

| メソッド | パス | 変更 |
|---|---|---|
| `GET /api/settings/service-presets` | プリセット一覧 | レスポンスに `keyTypes` と `locationTypes` の両方を含める |
| `GET /api/settings/services` | 有効サービス一覧 | 同上（各サービスに `keyTypes` + `locationTypes`） |
| `POST /api/settings/services` ほかサービス CRUD | 変更なし（共有サービスを操作するようになる） |
| `POST /api/settings/services/:serviceId/key-types` ほか | 変更なし |
| `POST /api/settings/services/:serviceId/location-types` | **新設**（現 `/api/settings/location-services/:id/types` の移設） |
| `DELETE /api/settings/services/:serviceId/location-types/:typeId` | **新設**（同上） |
| `/api/settings/location-service-presets`・`/api/settings/location-services` 系 | **廃止** |
| `GET /api/location-options` | `GET /api/settings/services` に集約できるため**廃止**し、クライアントは services から locationTypes を使う |

### 5.2 選択肢の返し方

`GET /api/settings/services` のレスポンス例：

```json
{
  "services": [
    {
      "id": "svc_x",
      "name": "GitHub",
      "isPreset": true,
      "keyTypes": [{ "id": "kt_1", "name": "PAT (classic)", "isPreset": true }],
      "locationTypes": [{ "id": "lt_1", "name": "Repository Secret", "isPreset": true }]
    }
  ]
}
```

- Credential 作成フォーム: `keyTypes` を使う
- 手動 Location 作成フォーム: `locationTypes` を使う。**ロケーションタイプ 0 件のサービスも表示する**
  （ユーザーのシナリオどおり「Credential 用に登録済みの SaaS X に Location を置く」場合、
  インライン作成でタイプを足せる。`settings:create` がない場合は既存の empty-state 案内を表示）

---

## 6. UI 設計

### 6.1 Settings

Phase 12 で導入した「Credential サービス / Location サービス」の**タブを廃止**し、
`/settings/services` の 1 ページに統合する。`/settings/location-services` は削除。
その後、Settings 全体はサービス・API トークン・組織のタブに分けた（[ADR 020](../adr/020-settings-tabs.md)）。サービスの一覧は 1 ページのまま。

- サービス一覧（プリセット + カスタム）は現行のまま
- サービス詳細ダイアログに **「キータイプ」「ロケーションタイプ」の 2 セクション**を表示し、
  それぞれプリセット一覧 + カスタム追加 / 削除を提供する（現行 ServiceDetailDialog の
  タイプセクションを 2 つに拡張）

### 6.2 作成ダイアログ

- Credential 作成 / Enrichment フォーム: 変更なし（services の `keyTypes` を使用）
- 手動 Location 作成ダイアログ: サービス select には全 active サービスを表示し、
  タイプ select は選択サービスの `locationTypes` に絞る。インライン作成（サービス /
  ロケーションタイプ）は現行 UI のまま、エンドポイントだけ統合先に変更
- インライン作成したカスタムサービスは**その場で Credential / Location 両方から使えるようになる**（統合の主目的）

### 6.3 表示系

Inventory / Inbox / Slack の表示はサービス名・タイプ名を出しているだけなので変更なし。

---

## 7. マイグレーション（0017）

0016 は staging 適用済みのため、**新規マイグレーション 0017** として実装する（0016 は変更しない）。

1. `credential_service_presets` → `service_presets`、`credential_services` → `services` にリネーム
   （`identity_credentials` / `credential_key_types` からの FK はリネームに追従）
2. `location_service_presets` の行を name で `service_presets` にマージ
   （GitHub / Google Cloud / AWS は名前一致で既存行を使用。location 側にしかないプリセットはコピー）。
   `location_type_presets.service_preset_id` をマージ先に付け替え
   （`location_service_presets` の DROP は `location_services.preset_id` が参照しているため手順 5 で行う）
3. **組織ごとの `location_services` マージ**:
   a. プリセット由来: `(organization_id, マージ後 preset_id)` で `services` に既存行があればそれを使用、なければ INSERT
   b. カスタム: `(organization_id, name)` で `services` に既存行があればそれを使用（credential 側と同名カスタムは同一サービスとみなす）、なければ INSERT
   c. `is_active` が両側で食い違う場合は **OR（どちらかで有効なら有効）** とする
4. `location_types.service_id` と `identity_locations.service_id` をマージ先 `services.id` に UPDATE
5. `location_services` と `location_service_presets` を DROP、一意インデックス・FK を整理
6. スクラッチ PostgreSQL 16 で「credential 側 GitHub 有効 + location 側 GitHub 有効」「両側に同名カスタム」
   「片側のみ」の 3 パターンを投入して検証する

### デプロイ時の注意

0017 もテーブルリネームを含む非互換変更のため、Phase 12 と同様
**scanner / slack-app イメージの再デプロイをマイグレーションと同時に行う**こと
（spec-location-service-type.md §8 の注意を参照）。

---

## 8. 監査ログ

サービス操作のアクションを `service.*` に統一する（新規操作から適用。既存の
`credential_service.*` / `location_service.*` の行は履歴としてそのまま残す）。

```typescript
RESOURCE_TYPES.SERVICE = 'service'

SERVICE_PRESET_ACTIVATE: 'service.preset_activate',
SERVICE_PRESET_DEACTIVATE: 'service.preset_deactivate',
CUSTOM_SERVICE_CREATE: 'service.custom_create',
CUSTOM_SERVICE_UPDATE: 'service.custom_update',
CUSTOM_SERVICE_DELETE: 'service.custom_delete',
CUSTOM_KEY_TYPE_CREATE: 'service.key_type_create',
CUSTOM_KEY_TYPE_DELETE: 'service.key_type_delete',
CUSTOM_LOCATION_TYPE_CREATE: 'service.location_type_create',
CUSTOM_LOCATION_TYPE_DELETE: 'service.location_type_delete',
```

---

## 9. 影響範囲まとめ

### packages/db

- スキーマ: `service-presets.ts` / `services.ts`（リネーム）、`location-type-presets.ts` /
  `location-types.ts`（FK 付け替え）、`location-service-presets.ts` / `location-services.ts` 削除、relations 更新
- `service-config-service.ts` に credential-config-service + location-config-service を統合（+ テスト統合）
- マイグレーション 0017 + スクラッチ検証、`pnpm db:erd`
- seeds: `service-presets.ts` に統合（キータイプ + ロケーションタイプ）
- 監査ログ定数の統一

### jobs/scanner

- `autoActivateForIntegration` の 1 回呼びに統一（`autoActivateLocationForIntegration` 廃止）

### apps/web

- `/api/settings/location-*` 系・`/api/location-options` を廃止し services 系へ集約（+ テスト移設）
- Settings をタブなしの 1 ページに戻し、ServiceDetailDialog を 2 セクション化
- `useLocationOptions` / `useCredentialServiceOptions` を `useServiceOptions` に統合
- ServiceTypeSelect のエンドポイント切替

### 影響なし

- `identity_credentials` / `identity_locations` のカラム構成（`service_id` の参照先が変わるだけ）
- スキャナの Location 書き込み・resolveLocationType の解決方式
- ノート機能・risks / inbox_items

---

## 10. 未決事項

| # | 論点 | 暫定方針 |
|---|---|---|
| 1 | マージ時に credential 側と location 側で `is_active` が食い違う場合 | OR（どちらかで有効なら有効）。参照されているものが使えなくなる事故を避ける |
| 2 | Settings の画面構成 | タブ廃止・1 ページ + サービス詳細に「キータイプ / ロケーションタイプ」2 セクション |
| 3 | 手動 Location ダイアログでのロケーションタイプ 0 件サービスの扱い | 表示する（インライン作成で足せる。権限がなければ既存の empty-state 案内） |
| 4 | 監査ログのアクション名 | `service.*` に統一。既存行はそのまま残す |
| 5 | テーブル名 | `service_presets` / `services` にリネーム（credential 側を正とし、staging のみのため一括切替。scanner / slack-app の同時再デプロイ必須） |
