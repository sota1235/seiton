# 仕様書: インテグレーション認証情報のセルフインベントリ（自動管理）

> ステータス: 実装済み（マイグレーション: `0020_integration_self_inventory.sql`）— 論点は対話レビューで決定済み（§13）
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
│ hint: キーID/指紋      │                    │       Credential Store    │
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
| `cloudflare` | API トークン | ✅ | UI から接続・切断・上書き。keyType = `API Token`、`identifier_hint` = **トークン値の SHA-256 フィンガープリント**（base64・44 文字）、`config_url` = `https://dash.cloudflare.com/{accountId}/api-tokens`。トークン ID は値からオフラインで導出できないため、スキャナが列挙する Account API Token（hint = トークン ID）とは §5.7 の dedupe では収束しない。代わりにスキャナが verify API で自身のトークン ID を特定し、列挙結果から自分自身を除外することで二重登録を防ぐ。verify で特定できなかった回はトークン Credential の作成自体を見送る（作成専用のため誤登録が恒久化する）。既知の制約: 同一アカウントに複数の Cloudflare インテグレーションを接続した場合、他の接続が預けたトークンは除外されず列挙・登録される（`jobs/scanner/src/cloudflare.ts`） |
| `anthropic` | Admin API Key | ✅ | UI から接続・切断・上書き。keyType = `Admin API Key`、`identifier_hint` = **Claude Console と同じ部分ヒント**（`sk-ant-admin01-abc...wxyz`。プレフィックス + 先頭 3 文字 + 末尾 4 文字）、`config_url` = `https://console.anthropic.com/settings/admin-keys`。Admin API Key 自身を列挙する API は無く、スキャナが列挙するのは通常の API キー（keyType `API Key`）のみのため、Cloudflare のような自己除外は不要 |
| `openai` | Admin API Key | ✅ | UI から接続・切断・上書き。keyType = `Admin API Key`、`identifier_hint` = 部分ヒント（`sk-admin-...wxyz`。プレフィックス + 末尾 4 文字）、`config_url` = `https://platform.openai.com/settings/organization/admin-keys`。スキャナは Admin API Key も列挙するため、預かったキー自身も一覧に現れる。スキャナが部分ヒントで管理行と突き合わせ、発行元の ID・有効期限・最終使用日時を反映する。自分自身を特定できない回は Admin API Key の新規作成を見送る（`jobs/scanner/src/openai.ts`） |
| `devin` | service user の API キー | ✅ | UI から接続・切断・上書き。keyType = `Service User API Key`、`identifier_hint` = **キーの SHA-256 フィンガープリント**、`config_url` = `https://app.devin.ai/settings/devin-api`。`GET /v3/self` で分かるのは service user の ID までで、キーの ID は分からない。そのためスキャナは、自身の service user のキーを新しく登録しないことで二重登録を防ぐ。service user の ID は管理 Credential の `issuer_scope` に記録し、差し替え後の旧キーや別の接続のキーにも適用する（`jobs/scanner/src/devin.ts`） |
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

現在「手動 Location」は `integration_id IS NULL` で判定している（`docs/specs/spec-location-service-type.md`）。管理 Location も `integration_id IS NULL` であるため、判定を以下へ変更する:

> 手動 Location = `integration_id IS NULL AND managed_integration_id IS NULL`

影響箇所: `updateManualLocation` / `deleteManualLocation` の対象判定、手動 Location 一意性インデックスの partial 条件（`identity_locations_manual_service_identifier_unique` に `AND managed_integration_id IS NULL` を追加）、UI の編集可否判定。

### 4.4 マイグレーション

`0020_integration_self_inventory.sql`（番号は実装時点の最新に合わせる）:

1. `identity_credentials.managed_integration_id` / `identity_locations.managed_integration_id` 追加（FK・INDEX・UNIQUE）
2. `notes.system_key` 追加（部分 UNIQUE）
3. 手動 Location 一意性インデックスの張り替え
4. seed（`pnpm db:seed`）で `seiton` プリセット投入
5. 既存インテグレーションへの一括バックフィルは行わない（§11）

スキーマ変更後は `pnpm db:erd` で `docs/erd.svg` を再生成すること。

---

## 5. ビジネスロジック

サービス層 `packages/db/src/services/managed-inventory-service.ts`（新規）に集約する。Route Handler からは直接 INSERT/UPDATE/DELETE しない。

### 5.1 接続時の自動生成

`POST /api/integrations`（credential 付き）の成功時、**同一トランザクション**で以下を生成する。credentials DB への保存（別 DB・トランザクション外）が失敗した場合は、管理レコード生成前に中断する（保存成功 → 管理レコード生成の順）。

#### 生成順序

1. `seiton` プリセットサービスを有効化（未有効の場合のみ）
2. 管理 Credential を**採用 or INSERT** — まず `(organization_id, key_type_id, identifier_hint)` の完全一致で既存 Credential を検索する。存在すれば（典型例: スキャナが先に検出していた行。§5.7）新規作成せず、その行に `managed_integration_id` をセットして採用する。存在しなければ INSERT
   - 採用時、人手で入力済みのメタデータ（purpose・owner・機密性・ローテ周期・管理者）は**保持**する。スキャナ生成のデフォルト値のまま（`enrichment_source = 'scanner'` かつ未 enrichment）の場合のみ、§5.1 の表の値で上書きする
   - **他のインテグレーションが管理中の行（`managed_integration_id` が他を指す行）は採用しない**。同じキーを複数のインテグレーションに設定した場合に管理行を横取りし合わないためで、この場合は同一キーでも別行を作る（スキャナの重複排除はいずれかの行に一致するため二重登録は増えない）
   - 採用時は `status` を `active` に戻す（過去に revoke 済みの行でも、seiton が現に使用中のキーになるため）
3. 管理 Location を INSERT
4. `nhi_links` で両者をリンク
5. システムノートを upsert（`system_key` で検索。なければ作成）し、`note_credentials` に管理 Credential を追加
6. 監査ログを記録（§9）

#### 生成される値（`gcp` の場合）

| レコード | フィールド | 値 |
|---|---|---|
| Credential | `service` / `keyType` | Google Cloud / Service Account Key（接続時に `autoActivateForIntegration` が有効化済み） |
| | `identifier_hint` | SA キー JSON の **`private_key_id` 全文**（暗号化前に web 側で抽出）。**スキャナが SA キー Credential に格納するキー ID と同じ規約**であり、これによりスキャナの既存重複排除（§5.7）がそのまま効く。キー ID はコンソールにも表示される公開識別子であり秘密ではない（スキャナ実装で確立済みの整理）。`private_key_id` が無い場合は NULL |
| | `purpose` | `seiton の Google Cloud 連携（自動スキャン）に使用` |
| | `sensitivity_level` | `high`（組織横断の閲覧権限を持つキーのため） |
| | `rotation_period_days` | `90`（初期値。ユーザーが変更可能） |
| | `last_rotated_at` | 接続日時（キーを新規発行して預ける前提の初期値） |
| | `owner_user_id` | 接続操作を行ったユーザー |
| | `config_url` | `https://console.cloud.google.com/iam-admin/serviceaccounts?project=<projectId>`（projectId が取れる場合のみ） |
| | `enrichment_source` | `'integration'`（新規の値） |
| | `managed_integration_id` | 当該インテグレーション ID |
| Location | `service` / `type` | seiton / Integration Credential Store |
| | `identifier` | `seiton / <表示名>`（Location 詳細の見出し・一覧にそのまま出るため人が読める文字列にする。一意性は `managed_integration_id` の UNIQUE で担保しており識別子には依存しない。表示名の変更に追随する） |
| | `path` | `integrations/<インテグレーション ID>`（表示名が変わっても壊れないアプリ内の位置） |
| | `config_url` | `/integrations`（アプリ内パス） |
| | `setter_email` | 接続操作を行ったユーザーのメールアドレス |
| | `note`（メモ欄） | `インテグレーション接続時に自動登録されました。切断すると自動的に解消されます。` |
| | `managed_integration_id` | 当該インテグレーション ID |
| ノート | `title` 初期値 | `seiton インテグレーション認証情報` |
| | `system_key` | `integration_credentials` |
| | `category` | `system` |
| | `body` 初期値 | 定型文（`packages/shared/src/managed-note-template.ts` を単一のソースとする。自動管理の説明・切断時の挙動・ローテーション手順へのリンクを含む） |
| | `created_by` / 管理者 | 接続操作を行ったユーザー（管理者不在のノートを作らない既存ルールに従う） |

`github` の場合の差分: keyType = `GitHub App Private Key`、`identifier_hint` = **秘密鍵のフィンガープリント**（`purpose` = `seiton の GitHub 連携（自動スキャン）に使用`、`config_url` = `https://github.com/settings/apps`）。

フィンガープリントは **GitHub App の設定ページに表示される値と同じ形式**（公開鍵 DER の SHA-256 を base64 エンコードした 44 文字）とする。GitHub がドキュメントで検証用に案内している以下のコマンドと同じ計算であり、画面の値と GitHub 側を突き合わせて「どの鍵か」を判別できる:

```
openssl rsa -in PATH_TO_PEM_FILE -pubout -outform DER | openssl sha256 -binary | openssl base64
```

導出は `@seiton/shared/github-private-key` の `githubPrivateKeyFingerprint()` に実装し、暗号化前・監査ログ記録前に計算する。GitHub は同一 App のまま鍵だけをローテーションするため App ID では鍵単位の同一性を追えないが、フィンガープリントなら鍵の差し替えを検知できる（§5.5）。公開鍵のハッシュであり秘密情報ではない（GitHub も UI 上に表示している）。`identifier_hint` は varchar(50) で 44 文字が収まる。

#### ノート作成時のタイトル衝突

同名の active な通常ノートが既に存在する場合、`seiton インテグレーション認証情報 (2)` のように連番サフィックスで回避する（システムノートの同一性は `system_key` で担保されるため、タイトルは表示用でしかない）。

#### アーカイブ済みシステムノートの復元

全切断後にアーカイブされたシステムノートは、次の接続で管理メンバーを持たせる前に **active へ復元**する（同名の active ノートがある場合は連番サフィックスで回避）。アーカイブ済みノートに管理メンバーが入ると「管理メンバーがいる間はアーカイブ不可」（§5.3）の不変条件が壊れた状態で固定されるため。

### 5.2 認証情報の更新（ローテーション）

**Credential の行は物理キーと 1:1** とする（行 = 「seiton 連携キーという役割」ではない）。キーが差し替われば行も替わる。スキャナの「1 キー = 1 行（キー ID で同定）」という前提と揃えることで、二重登録が構造的に起きない（§5.7）。

`PUT /api/integrations/:id/credential` の成功時、同一トランザクションで以下を行う。新旧のキー ID（`identifier_hint`）が同じ場合（同一キーの再アップロード）は何もしない。

1. **新キーの Credential を採用 or 作成**（§5.1 生成順序 2 と同じロジック。スキャナが新キーを先に検出済みならその行を採用する）。`last_rotated_at = now()`
2. 旧管理 Credential から owner・機密性・ローテ周期・管理者（`credential_admins`）を新 Credential へ**コピー**する（採用行に人手入力済みの値がある場合はそちらを優先）
3. seiton Location との `nhi_links` を旧 Credential から新 Credential へ付け替える
4. 新 Credential をシステムノートに追加する
5. **旧管理 Credential を解放**する — `managed_integration_id` を NULL にし、`purpose` 末尾に「（ローテーション済み: YYYY-MM-DD。旧キーが連携先に残っていれば失効してください）」を追記。行・ノートメンバーシップは残す
6. 監査ログを記録（§9。`before` / `after` に旧・新の credentialId を含める）

旧キーは連携先（GCP 等）にまだ存在していることが多い。解放された旧 Credential は履歴・文脈付きで棚卸し対象に残り、Location 未登録警告と未紐付け NHI ルールが**旧キーの失効忘れの検知**として機能する。旧キーが次回スキャンで再検出されても、解放済み行がキー ID 全文の hint を保持しているためスキャナの重複排除に一致し、新規作成はされない。

管理レコードが存在しない場合（本機能の導入前から接続済みのインテグレーション等）は、このタイミングで §5.1 と同様に**生成**する（自己修復。§11）。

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

削除対象は「このインテグレーション経由でのみ検出されたデータ」に限る。以下はロック・他データの参照を迂回して消さないよう**除外**する:

- **他のインテグレーションの管理 Credential**（自分の管理レコードは先に解除済みのため、この時点で `managed_integration_id` が残っている行は他インテグレーション所有）
- **このインテグレーション以外の Location にもリンクされている Credential**（キーが他所にも設置されている事実ごと消えてしまうため。当該インテグレーションの Location とのリンクだけ解消される）

#### 順序の注意

切断処理は現在 `integrations` 行の削除を含むため、FK 制約により**管理レコードの解除を `integrations` 削除より前に**同一トランザクション内で実行する。

### 5.5 GitHub の扱い

**実運用の経路は UI からの接続**（`POST /api/integrations` / `PUT .../credential`）であり、gcp と同じ同期フロー（§5.1・§5.2）に乗る。hint は秘密鍵のフィンガープリント（§5.1）。導入前から接続済みのものは認証情報の保存し直しでカバーする（§11）。

環境変数ベースの起動時同期（`sync-github-integration.ts`）にも同じ管理レコード同期を実装してあるが、**この関数は現状呼び出し元が存在しない**（web の instrumentation が noop のまま）。将来配線した場合の挙動:

- 管理レコードが存在しない → §5.1 と同様に生成。actor は `system`。`owner_user_id` / `setter_email` は NULL、ノート管理者は org admin 全員を初期設定
- 存在する → 環境変数の秘密鍵からフィンガープリントを計算し、保存済み `identifier_hint` と比較する。**異なっていれば鍵がローテーションされたとみなし**、§5.2 のローテーションフローを実行する。同じなら no-op

### 5.6 冪等性・自己修復

- 生成は `managed_integration_id` の UNIQUE 制約により重複しない。既存があれば更新（upsert 的挙動）
- ユーザーが管理レコードを消す手段はロックにより存在しないが、万一欠損していた場合（過去データ・障害）は §5.2 の自己修復パスで再生成される
- `seiton` サービスや Location タイプがユーザー操作で無効化されている場合、生成時に再有効化する（既存の `activatePreset` の再有効化フローに乗せる）

### 5.7 スキャナとの重複排除（預けたキー自身の再検出）

GCP スキャナは IAM API で**全サービスアカウントの全キーを列挙し、`identity_credentials` を直接作成する**（`jobs/scanner/src/gcp.ts`）。したがって seiton に預けたキー自身も接続後の初回スキャンで必ず検出される。二重登録は以下の設計で防ぐ。

**原則: Credential の同定はキー ID（`identifier_hint` の完全一致）で行い、規約を全経路で統一する。**

| 経路 | キー ID の由来 | 重複排除 |
|---|---|---|
| スキャナ（既存実装） | IAM API の keyId | 作成前に `(organization_id, key_type_id, identifier_hint)` で既存チェック（実装済み） |
| 接続時の管理 Credential 生成（§5.1） | SA キー JSON の `private_key_id`（= 同じ値） | 同じキーで既存チェックし、あれば採用 |
| ローテーション（§5.2） | 新キーの `private_key_id` | 同上。旧キーは解放済み行が hint を保持し続けるためスキャナ側でスキップされる |

- 順序によらず収束する: **接続 → スキャン**ではスキャナが管理 Credential を発見してスキップし、**スキャン → 接続**では生成側がスキャナ製の行を採用する。どちらの経路でも 1 キー = 1 行
- **スキャナ側のコード変更は不要**。既存の重複排除ロジックに hint の規約を合わせることで解決する
- スキャナが管理 Credential を見つけた場合に上書きしてよいのは、既存挙動どおり作成のみ（SA キー Credential はスキャナでは更新しない）。`managed_integration_id` を消したり hint を変えたりしない
- GitHub: スキャナが Credential を作るのは Deploy Key のみで、App 秘密鍵は GitHub API から列挙できないため、スキャナ起因の二重登録は発生しない
- 人手（enrichment・手動作成）による同一キーの重複登録は本仕様のスコープ外とする。Credential 全般の課題であり、作成時の hint 一致警告を将来検討する（§13 #12）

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

- インテグレーション詳細ページの「認証情報」の項目に「インベントリで見る」リンクを追加し、管理 Credential 詳細（`/inventory/credentials/:id`）へ遷移できるようにする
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

## 10. 要対応の検知との関係

> リスク評価は廃止し、要対応は Inbox のタスクとして導出している（[ADR 014](../adr/014-retire-risk-engine.md)）。本書の「リスク評価」は、このタスクの導出に読み替える。

- 管理 Credential は通常の Credential としてリスク評価の対象になる。これが本機能の主目的の一つであり、**seiton が預かるキー自体のローテーション期限超過（90 日ルール）を seiton 自身が検知・通知する**
- `rotation_period_days = 90` の初期値と `last_rotated_at` の自動更新（§5.2）により、ローテーションフローが「インテグレーションの認証情報を上書き → リスク解消」として閉じる

---

## 11. 既存インテグレーションの扱い

**一括バックフィルは提供しない。** 本機能は正式リリース前に導入するため移行対象の実データが存在せず、バックフィルは「credentials DB を復号できる実行環境」を migration job に用意する必要がある（`CREDENTIAL_ENCRYPTION_KEY` の付与）割に、リリース後は不要になるコードだからである。

本機能の導入前から接続済みのインテグレーションには管理レコードが無い状態になるが、**詳細ページの「認証情報」の **更新する** から認証情報を保存し直せば、その時点で §5.2 の自己修復パスが走り生成される**（切断・再接続は不要）。既にスキャナが同じキーを Credential 化していれば §5.7 の採用ロジックが働き、二重登録にはならない。

staging へのデプロイ時は `skip_migration=false` で実行すること（シードに `seiton` プリセット追加を含むため。`CLAUDE.md` の注意事項参照）。

---

## 12. テスト方針

| 対象 | 内容 |
|---|---|
| 単体（`managed-inventory-service.test.ts`） | 生成・更新・解除の各フロー / ロック判定（409）/ 冪等性 / タイトル衝突時の連番 / トランザクション失敗時に部分生成されないこと / **採用**（既存スキャナ製行がある場合に新規作成しないこと・人手メタデータが保持されること）/ **ローテーション**（解放 + 新規/採用・メタデータコピー・リンク付け替え・同一キー再アップロード時の no-op） |
| 単体（scanner） | 接続済みキーの keyId が管理 Credential の hint と一致する場合にスキャナが新規作成しないこと（既存の重複排除テストに管理 Credential のケースを追加） |
| 単体（既存サービス） | credential / location / note の変更系関数が管理レコードを拒否すること |
| E2E（`apps/web/e2e/`） | GCP 接続 → インベントリに Credential / Location / ノートが現れる → 削除・除外ボタンが無効 → 切断 → Location が解消され Credential が通常化し削除可能になる、の一連フロー。認証情報上書きで `last_rotated_at` が更新されることの確認 |

既存ルールどおり、push 前に `pnpm lint` / `pnpm typecheck` / `pnpm test`、web の画面・API 変更のため `pnpm test:e2e` を通すこと。

---

## 13. 決定事項（2026-08-16 対話レビューで確定）

自動登録とロックの背景は [ADR 003](../adr/003-self-inventory-integration-credentials.md) を参照。

| # | 論点 | 決定 | 理由 |
|---|---|---|---|
| 1 | ノートの単位 | **組織に 1 つのシステムノート** | 「seiton が預かるキー」という管理単位は 1 つで足り、ノートは束ねるためのものという既存設計に沿う。接続ごとの文脈は各 Credential の `purpose` で表現する |
| 2 | 解除時の Credential の扱い | **通常 Credential 化して残す**（`deleteAssociatedData=true` のときのみ削除） | 切断しても連携先のキーは失効していないため棚卸し対象として残す。revoke 記録は実態と矛盾し得るため採らない |
| 3 | Location の表現 | **`seiton` プリセット新設 + 1 接続 = 1 Location** | 既存 `integration_id`（スキャナ検出元）の流用は意味の衝突・upsert / 一意制約との干渉リスクがある。1 接続 1 行なら切断時の解消が Location 単位で追える |
| 4 | ロックの強さ | **org admin でも接続中は解消不可（権限よりロック優先）**。Revoke も接続中は禁止 | 「解消したければ先に切断」に導線を一本化し、接続中なのにインベントリに存在しない状態を誰も作れないことを不変条件にする |
| 5 | 管理 Credential の他 Location へのリンク | **許可** | 同一キーの使い回しという実態を記録できるべき。ロック対象は「seiton Location とのリンク解除」のみ。将来「複数箇所設置」のリスクルール化を検討 |
| 6 | `sensitivity_level` / `rotation_period_days` の初期値 | **`high` / `90`** | 閲覧専用でも組織横断のメタデータにアクセスできるキーのため high。90 日はベースラインポリシー（90 日ローテ未実施 = medium）と整合し、ローテ忘れ検知のドッグフーディングが成立する |
| 7 | GitHub（環境変数ベース）の扱い | **対象にする**（起動時同期で actor=system として upsert） | GitHub App 秘密鍵も seiton が保持する NHI。除外すると「預かるキーはすべて棚卸し対象」の原則に穴が開く |
| 8 | GitHub の `identifier_hint` | **GitHub App 設定ページと同じフィンガープリント**（公開鍵 DER の SHA-256 を base64 した 44 文字） | App ID では鍵単位の同一性を追えない。GitHub の画面と同じ値にすることで「どの鍵か」を突き合わせられ、鍵の差し替えもローテーションとして検知できる（§5.1・§5.5） |
| 9 | seiton 自身のアプリシークレット（DB パスワード等） | **対象外** | ユーザーが預けたものではなくデプロイ基盤の管理物であり、マルチテナント上どの組織のインベントリに属するかも定義できない（§1 非目標） |
| 10 | スキャナ再検出時の二重登録防止 | **hint をスキャナと同じ規約（キー ID 全文）に統一 + 生成時は既存行を採用（adoption）** | スキャナは SA キーをキー ID 全文の hint で Credential 化し既存チェックしている。規約を揃えれば接続→スキャン・スキャン→接続のどちらの順序でも 1 キー = 1 行に収束し、スキャナ側の変更が不要（§5.7） |
| 11 | ローテーション時の Credential モデル | **行 = 物理キー（旧行を解放し、新キーは新規作成 or 採用）** | スキャナの「1 キー = 1 行」前提と整合し重複が構造的に起きない。解放された旧行が履歴・文脈付きで残り、旧キーの失効忘れ検知として機能する（§5.2） |
| 12 | 人手（enrichment・手動作成）による重複登録 | **本仕様のスコープ外** | Credential 全般の課題。将来、作成時の hint 一致警告を別途検討する |
