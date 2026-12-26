# 実装計画

## 方針

- フェーズごとに **動作確認できる状態** を必ず作る
- 前フェーズが完了してから次フェーズに着手する
- 各タスクは `[ ]` チェックボックスで進捗管理する
- 作業を引き継ぐ際は「現在地」と「次にやること」をこのドキュメントに更新してから渡す

---

## フェーズ概要

| フェーズ | 内容 | フェーズ完了時に確認できること |
| --- | --- | --- |
| **Phase 0** | リポジトリ基盤・DB 環境 | ローカルで DB が起動しマイグレーションが通る |
| **Phase 1** | Web 基盤・認証 | Google ログインができ、Organization が自動作成される |
| **Phase 2** | インテグレーション管理・GitHub スキャン | GitHub App を接続してスキャンすると Location が DB に入る |
| **Phase 3** | Inbox・リスク評価（基本） | 未紐付け NHI・リスクが Inbox に一覧表示される |
| **Phase 4** | インベントリ・アイデンティティ詳細 | Location 一覧と詳細が見られ、手動 Enrichment ができる |
| **Phase 5** | Slack App・JIT Enrichment | Slack DM から Enrichment を完了できる |
| **Phase 6** | Slack リスク通知 | リスク検知時に Slack に通知が届き、Slack から対応できる |
| **Phase 7** | Google Cloud / AWS スキャン | Google Cloud・AWS の Secret が自動スキャンされる |
| **Phase 8** | ポリシー管理画面 | カスタムポリシーを UI で作成でき、リスク評価に反映される |
| **Phase 9** | ローテーション監視 | 期限切れキーの Inbox アイテムが自動生成される |
| **Phase 10-A** | 手動 staging デプロイ基盤 | 任意ブランチを `workflow_dispatch` で共有 staging 環境（Cloud Run）にデプロイできる |
| **Phase 10-B** | 本番運用・自動デプロイ・Jobs・Scheduler・slack-app | Cloud Run 上で本番相当の環境が動作する |
| **Phase 11** | ノート（Note）による束ね管理 | 複数の Credential / Location を 1 つのノートにまとめ、メモ・管理者・機密性をグループ単位で管理できる |
| **Phase 12** | Location サービス / タイプ・Manual インテグレーション廃止 | Integrations に自動連携のみが表示され、Location にカスタムサービス / タイプを設定できる |
| **Phase 13** | サービス定義の Credential / Location 統合 | 1 つのサービス（プリセット / カスタム）を Credential のキータイプと Location のロケーションタイプの両方で共有できる |
| **Phase 14** | seiton CLI（ローカル AI エージェント向け） | 手元のエージェントが CLI で Credential の登録・紐付け・ローテーション記録を人手なしに完了でき、監査ログにトークン経由と記録される |

---

## Phase 0: リポジトリ基盤・DB 環境

### 目的
モノレポ構成を整え、ローカルで PostgreSQL が動き、全テーブルが作成できる状態にする。

### タスク

#### リポジトリ構成
- [ ] `pnpm-workspace.yaml` を作成し、`apps/*` / `packages/*` / `jobs/*` を workspace に登録
- [ ] ルートの `package.json` に共通スクリプト（`dev`, `build`, `lint`）を定義
- [ ] `tsconfig.base.json` をルートに配置し、各パッケージから extends する

#### packages/db
- [ ] `packages/db` を作成し `package.json` / `tsconfig.json` を設定
- [ ] Drizzle ORM と `drizzle-kit` をインストール
- [ ] `packages/db/schema/` に全テーブルのスキーマを定義（`spec-database.md` 準拠）
  - [ ] `organizations.ts`
  - [ ] `users.ts`
  - [ ] `integrations.ts`
  - [ ] `identity-locations.ts`
  - [ ] `identity-credentials.ts`
  - [ ] `nhi-links.ts`
  - [ ] `risks.ts`
  - [ ] `inbox-items.ts`
  - [ ] `policies.ts`
  - [ ] `audit-logs.ts`
  - [ ] `scan-logs.ts`
  - [ ] `index.ts`（全スキーマの re-export）
- [ ] `drizzle.config.ts` を作成
- [ ] `pnpm migrate` でマイグレーションファイルを生成

#### packages/shared
- [ ] `packages/shared` を作成
- [ ] 共通の型定義（`InboxItemType`, `RiskSeverity`, `IntegrationType` 等の enum / const）を定義

#### ローカル開発環境
- [ ] `docker-compose.yml` を作成（PostgreSQL 16）
- [ ] `.env.example` を作成（必要な環境変数の一覧）
- [ ] `pnpm db:migrate` でローカル DB にテーブルが作成されることを確認

### ✅ フェーズ完了の確認
- `docker compose up` でローカル DB が起動する
- `pnpm db:migrate` を実行するとすべてのテーブルとインデックスが作成される

---

## Phase 1: Web アプリ基盤・認証

### 目的
Next.js アプリが起動し、Google OAuth でサインインできる。初回ログイン時に Organization と User が DB に作成される。

### タスク

#### apps/web セットアップ
- [ ] `apps/web` に Next.js 16 プロジェクトを作成（TypeScript + App Router + Tailwind CSS）
- [ ] shadcn/ui をセットアップ
- [ ] `packages/db` を依存に追加
- [ ] `Dockerfile` を作成

#### 認証
- [ ] Auth.js (NextAuth v5) をインストール・設定
- [ ] Google OAuth Provider を設定
- [ ] `signIn` / `signOut` の Route Handler を設定（`/api/auth/[...nextauth]`）
- [ ] セッション取得ヘルパー（`getSession`, `requireSession`）を `src/lib/auth.ts` に実装

#### ログイン画面
- [ ] `/login` ページを作成
- [ ] "Google でサインイン" ボタンを実装
- [ ] 未認証時のリダイレクト（`/` → `/login`）を middleware で実装

#### Organization 自動作成
- [ ] Auth.js の `signIn` コールバックで初回ログイン時の処理を実装
  - Google アカウントのドメインで `organizations` を upsert
  - `users` を upsert（`organization_id` を紐付け）
- [ ] 認証後は `/inbox` にリダイレクト

#### 共通レイアウト
- [ ] 認証後のレイアウトコンポーネントを作成（サイドナビ・ヘッダー）
- [ ] サイドナビのリンク: Inbox / Inventory / Policies / Integrations

### ✅ フェーズ完了の確認
- `http://localhost:3000` にアクセスすると `/login` にリダイレクトされる
- Google でサインインすると `organizations` / `users` テーブルにレコードが作成される
- サインイン後は `/inbox`（空のページ）が表示される

---

## Phase 2: インテグレーション管理・GitHub スキャン

### 目的
GitHub App を接続し、スキャンを実行すると GitHub Actions Secrets が `identity_locations` に保存される。

### タスク

#### Internal API 基盤
- [ ] API Route の認証ミドルウェアを実装（`src/lib/api-auth.ts`）
  - セッション Cookie 検証
  - `organization_id` のコンテキスト注入

#### /integrations 画面 + API
- [x] `GET /api/integrations` を実装
- [x] `DELETE /api/integrations/:id` を実装
- [x] `/integrations` ページを作成（一覧表示）
- [x] GitHub 連携を環境変数ベースに移行（`GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_INSTALLATION_ID`）
- [x] `packages/shared/src/github-config.ts` — GitHub 設定ユーティリティ
- [x] `packages/db/src/sync-github-integration.ts` — 起動時の integrations レコード自動同期（その後 UI からの接続に置き換わり未使用となったため削除済み）
- [x] `GET /api/integrations/github/app-info` — GitHub App 情報取得 API（呼び出し元がなくなったため削除済み）
- [x] GitHub Integration カードに Organization 名・App 名をリンク付きで表示

#### scanner-job（GitHub のみ）
- [ ] `jobs/scanner` を作成し `package.json` / `tsconfig.json` を設定
- [ ] `packages/db` を依存に追加
- [ ] GitHub App Installation Token 取得ロジックを実装
- [ ] GitHub API クライアント（`@octokit/rest` または `@octokit/app`）をセットアップ
- [ ] Organization Secrets のスキャンを実装
- [ ] Repository Secrets のスキャンを実装
- [ ] `identity_locations` への差分 upsert（新規・更新・soft delete）を実装
- [ ] `scan_logs` への記録を実装
- [ ] `Dockerfile.scanner` を作成
- [ ] ローカルで `node jobs/scanner/src/index.ts` として実行できるようにする

#### スキャン手動実行 API
- [ ] `POST /api/integrations/:id/scan` を実装（ローカルでは直接 Job 関数を呼び出す形で）

### ✅ フェーズ完了の確認
- 環境変数を設定した状態で `/integrations` に GitHub integration が表示される
- 「スキャン実行」ボタンを押すと `identity_locations` にレコードが追加される
- `scan_logs` にスキャン結果が記録される

---

## Phase 3: Inbox・リスク評価（基本）

### 目的
スキャン結果に基づいてリスクが評価され、Inbox にアイテムが表示される。基本的なアクション（対応済み・スヌーズ・dismiss）が動作する。

### タスク

#### ベースラインポリシーのシード
- [ ] `packages/db/seeds/baseline-policies.ts` を作成
- [ ] 4つのベースラインルールを `policies` テーブルに INSERT するシードスクリプトを実装
  - Owner権限禁止 / Admin権限禁止 / 90日ローテーション未実施 / 未紐付けNHI
- [ ] `pnpm db:seed` コマンドを追加

#### risk-assessment-job（基本）
- [ ] `jobs/risk-assessment` を作成
- [ ] ポリシー評価エンジンの中核ロジックを実装（`condition` の評価）
- [ ] `risks` テーブルへの UPSERT を実装
- [ ] `inbox_items` への INSERT を実装（type: `unlinked`, `risk`）
- [ ] 既存リスクが解消された場合の status 更新を実装
- [ ] scanner-job 完了後に risk-assessment-job を連続実行できるようにする（ローカル）

#### Inbox API
- [ ] `GET /api/inbox` を実装（フィルタ: type / status / severity）
- [ ] `PATCH /api/inbox/:id` を実装（status 更新）
- [ ] `POST /api/inbox/:id/snooze` を実装
- [ ] `POST /api/inbox/:id/dismiss` を実装

#### /inbox 画面
- [ ] アイテム一覧を表示するページを作成
- [ ] 種別アイコン・重要度バッジを表示
- [ ] 種別・インテグレーション・重要度のフィルタ UI
- [ ] 各アイテムのアクションボタンを実装
  - `unlinked`: 「手動で入力する」（詳細画面へ） / 「無視する」
  - `risk`: 「対応済みにする」 / 「スヌーズ」

### ✅ フェーズ完了の確認
- `pnpm db:seed` でベースラインポリシーが登録される
- スキャン → risk-assessment 実行後、未紐付け Location の Inbox アイテムが表示される
- 「対応済みにする」「スヌーズ」「無視する」が正しくステータスを更新する

---

## Phase 4: インベントリ・アイデンティティ詳細

### 目的
全 NHI の一覧が見られ、詳細画面から手動で Credential を登録できる（Slack なしでも Enrichment が完結する）。

### タスク

#### インベントリ API
- [ ] `GET /api/inventory/locations` を実装（フィルタ・ソート対応）
- [ ] `GET /api/inventory/credentials` を実装
- [ ] `GET /api/inventory/:nhiId` を実装（Location + Credential + リスク + 履歴）
- [ ] `PATCH /api/inventory/:nhiId` を実装（メタデータ更新）
- [ ] `GET /api/inventory/:nhiId/history` を実装

#### /inventory 画面（Location タブ）
- [ ] Location タブ・Credential タブのレイアウトを作成
- [ ] Location 一覧テーブルを実装（カラム: Secret 名 / インテグレーション / パス / 紐付け状態 / リスク / 最終スキャン）
- [ ] フリーワード検索・フィルタ・ソートを実装

#### /inventory 画面（Credential タブ）
- [ ] Credential 一覧テーブルを実装（カラム: サービス名 / 種別 / 設置場所数 / オーナー / 最終ローテーション / リスク）

#### /inventory/:nhiId（アイデンティティ詳細）
- [ ] Location 情報セクションを実装
- [ ] Credential 情報セクション（未紐付けの場合は「登録する」フォームを表示）を実装
- [ ] 手動 Enrichment フォームを実装
  - サービス名・キー種別・用途・権限・オーナー・機密性レベル・ローテーション周期
  - 送信 → `PATCH /api/inventory/:nhiId`
- [ ] メタデータのインライン編集を実装
- [ ] リスク一覧セクションを実装
- [ ] 設置場所（Locations）一覧を実装
- [ ] アクション履歴（audit_logs）を実装

#### audit_logs への記録
- [ ] NHI メタデータ更新時に `audit_logs` へ記録するユーティリティを実装

### ✅ フェーズ完了の確認
- `/inventory` で Location/Credential タブが切り替わり、一覧が表示される
- `/inventory/:nhiId` で詳細情報が確認できる
- 手動 Enrichment フォームで Credential を登録すると `nhi_links` が作成され、Inbox の `unlinked` アイテムが `resolved` になる

---

## Phase 5: Slack App・JIT Enrichment

### 目的
Slack DM 経由で Enrichment が完了できる。未紐付け NHI の Inbox アイテムから「Slack で確認を送る」が機能する。

### タスク

#### apps/slack-app セットアップ
- [x] `apps/slack-app` を作成し `package.json` / `tsconfig.json` を設定
- [x] `@slack/bolt` をインストール
- [x] Express アダプタで HTTP モードのサーバーをセットアップ
- [x] `/slack/events` エンドポイントを設定
- [x] `/health` エンドポイントを実装
- [ ] `Dockerfile` を作成

#### Enrichment サービス共通化
- [x] `packages/db/src/services/enrichment-service.ts` に enrichment ロジックを抽出
- [x] 既存 `PATCH /api/inventory/:nhiId` を `performEnrichment()` 呼び出しに置き換え

#### web Internal API の追加
- [x] `GET /api/internal/locations/:locationId` を実装
- [x] `POST /api/internal/enrichment` を実装
  - Credential 作成
  - 同一 identifier の未紐付け Location を全検索
  - `nhi_links` に一括 INSERT
  - Inbox `unlinked` アイテムを `resolved` に更新
- [x] `POST /api/internal/send-dm` を実装（DM 転送 + カウント更新）
- [x] Internal API の認証ミドルウェアを実装（開発環境では Bearer トークン認証）

#### web Internal API クライアント（slack-app 側）
- [x] `apps/slack-app/src/client/web-api.ts` を実装（web Internal API を呼び出すクライアント）

#### JIT Enrichment DM 送信
- [x] 送信先 Slack User ID 特定ロジックを実装（`setter_email` → `users.lookupByEmail`）
- [x] DM 送信関数を実装（Block Kit メッセージフォーマット）
- [x] Inbox アイテムの `slack_dm_sent_at` / `slack_dm_target_user_id` を更新
- [x] `POST /api/inbox/:id/send-slack-dm` を実装（Web UI からの DM 送信）

#### Enrichment インタラクション
- [x] `enrichment_open_modal` ボタンハンドラを実装（モーダルを開く）
- [x] Enrichment モーダルのビュー定義を実装（Block Kit）
  - 同一 identifier の未紐付け Location が複数ある場合の追加チェックリストを含む
- [x] `enrichment_submit` モーダル送信ハンドラを実装
  - `POST /api/internal/enrichment` を呼び出す
  - DM に完了メッセージを送信

#### 担当者変更フロー
- [x] `enrichment_not_owner` ボタンハンドラを実装
- [x] `reassign_owner_submit` ハンドラを実装（転送先選択モーダル + DM 転送）

#### Web UI からのトリガー
- [x] Inbox の `unlinked` アイテムの「Slack で確認を送る」ボタンを実装
- [x] DM 送信済み状態の表示（「Slack 送信済み」バッジ）
- [x] Storybook に Slack DM 関連ストーリーを追加

### ✅ フェーズ完了の確認
- Inbox の「Slack で確認を送る」を押すと対象ユーザーに DM が届く
- DM の「入力して回答する」からモーダルを開いて送信すると Credential が登録される
- 複数 Location がある場合、チェックした Location すべてに紐付けられる
- Enrichment 完了後、Inbox の `unlinked` アイテムが `resolved` になる

---

## Phase 6: Slack リスク通知

### 目的
リスク検知時に Slack 通知が届き、Slack 上から対応できる。

### タスク

#### Pub/Sub のローカル環境
- [ ] `docker-compose.yml` に Google Cloud Pub/Sub エミュレータを追加
- [ ] `nhi-detected` / `risk-flagged` / `enrichment-completed` トピックをセットアップ
- [ ] risk-assessment-job から `risk-flagged` を発行するよう更新
- [ ] scanner-job から `nhi-detected` を発行し、risk-assessment-job が購読するよう更新

#### slack-app の Pub/Sub 購読
- [ ] `apps/slack-app/src/pubsub/` に `risk-flagged` サブスクライバを実装
- [ ] `risk-flagged` 受信 → リスク通知 DM 送信ロジックを実装
  - NHI のオーナーチームが未登録の場合はスキップ
- [ ] リスク通知 Block Kit メッセージを実装

#### Slack からのアクション
- [ ] `risk_resolved` ボタンハンドラを実装（`PATCH /api/inbox/:id`）
- [ ] `risk_snooze` ボタンハンドラを実装（`POST /api/inbox/:id/snooze`）

### ✅ フェーズ完了の確認
- リスクが検知されると（オーナー登録済みの NHI の場合）Slack DM が届く
- Slack の「対応済みにする」ボタンで Inbox アイテムが `resolved` になる
- Slack の「スヌーズ」ボタンでアイテムがスヌーズされる

---

## Phase 7: Google Cloud / AWS スキャン

### 目的
GitHub 以外のインテグレーションもスキャンできる。

### タスク

#### Google Cloud スキャン
- [ ] `/integrations` 画面に Google Cloud 接続フローを追加（プロジェクト ID + SA JSON アップロード）
- [ ] `POST /api/integrations` に Google Cloud type を対応
- [ ] scanner-job に Google Cloud Secret Manager スキャンを実装（`@google-cloud/secret-manager`）
- [ ] scanner-job に Google Cloud Service Account Keys スキャンを実装
- [ ] Google Cloud の setter 特定ロジックを実装（Secret の labels から）

#### AWS スキャン
- [x] `/integrations` 画面に AWS 接続フローを追加（IAM Role ARN 入力）
- [x] `POST /api/integrations` に AWS type を対応
- [x] scanner-job に AWS IAM Access Keys スキャンを実装（`@aws-sdk/client-iam`）
- [x] scanner-job に AWS Secrets Manager スキャンを実装（`@aws-sdk/client-secrets-manager`）

### ✅ フェーズ完了の確認
- Google Cloud プロジェクトを接続してスキャンすると Secret Manager の Secret が Location として登録される
- AWS を接続してスキャンすると Secrets Manager の Secret が Location として、IAM Access Key が Credential として登録される

---

## Phase 8: ポリシー管理画面

### 目的
カスタムポリシーを UI で作成・編集でき、リスク評価に即時反映される。

### タスク

#### ポリシー API
- [ ] `GET /api/policies` を実装
- [ ] `POST /api/policies` を実装（カスタムポリシー作成）
- [ ] `PUT /api/policies/:id` を実装
- [ ] `DELETE /api/policies/:id` を実装
- [ ] `PATCH /api/policies/:id/toggle` を実装（enabled 切り替え）

#### /policies 画面
- [ ] ベースラインポリシーの一覧表示（有効/無効トグル）
- [ ] カスタムポリシーの一覧表示
- [ ] カスタムポリシー作成フォームを実装
  - 条件ビルダー（field / operator / value の選択 UI）
- [ ] カスタムポリシー編集・削除

### ✅ フェーズ完了の確認
- カスタムポリシーを作成すると次回のリスク評価で反映される
- ベースラインポリシーを無効にするとそのルールでリスクが生成されなくなる

---

## Phase 9: ローテーション監視

### 目的
NHI ごとにローテーション期限を設定でき、期限切れ・近接時に自動で Inbox アイテムが生成される。

### タスク

#### risk-assessment-job の定期バッチ拡張
- [ ] Cloud Scheduler トリガー（ローカルは cron 相当の手動実行）を追加
- [ ] 全 Credential のローテーション期限チェックロジックを実装（`spec-jobs.md §3.4` 準拠）
- [ ] `rotation_due` 型の Inbox アイテム生成を実装（重複作成防止）
- [ ] `risk-flagged` Pub/Sub を発行

#### Web UI の対応
- [ ] Identity 詳細画面の「ローテーション済みにする」ボタンを実装
  - `last_rotated_at` を現在日時で更新
  - 関連する `rotation_due` Inbox アイテムを `resolved` に更新
- [ ] Inbox の `rotation_due` アイテムの「ローテーション済みにする」「スヌーズ」を実装

### ✅ フェーズ完了の確認
- `rotation_period_days` を設定した Credential に対してバッチを実行すると、期限切れの場合 `rotation_due` Inbox アイテムが作成される
- 「ローテーション済みにする」を押すと `last_rotated_at` が更新されアイテムが resolved になる

---

## Phase 10-A: 手動 staging デプロイ基盤

### 目的
任意のブランチのコードを、単一の共有 staging 環境（Cloud Run）に手動デプロイできる。PRごとの環境隔離は行わない（OAuth リダイレクトURI事前登録制・Slack Webhook URL固定制・DB分離のコストが大きいため）。対象は `apps/web` のみ。

### タスク

#### terraform（`sota1235_terraform` リポジトリ、`terraform/google/seiton-staging/`）
- [x] GCPプロジェクト定義（`seiton-staging`）
- [x] 必要な API 有効化（Cloud Run / Cloud SQL / Secret Manager / Artifact Registry / IAM）
- [x] Cloud SQL for PostgreSQL 16 インスタンス・DB（`seiton_staging` / `seiton_credentials_staging`）・ユーザー定義
- [x] Artifact Registry リポジトリ定義
- [x] Secret Manager シークレットの器を定義（値は未投入）
- [x] Cloud Run サービス（`seiton-web-staging`）・Cloud Run Job（`seiton-migration-staging`）定義
- [x] サービスアカウント3種・Workload Identity連携（GitHub Actions OIDC）定義
- [x] `terraform apply` の実行（`db-f1-micro` tier 用の `edition = "ENTERPRISE"` 指定、Cloud Run の `deletion_protection = false`、`google_sql_user` のパスワードを `random_password` で生成する修正を経て成功。`terraform plan` で差分なしを確認済み）

#### 手動セットアップ（apply後）
- [x] Secret Manager への値投入（`DATABASE_URL` / `CREDENTIALS_DB_URL` / `AUTH_SECRET` / `AUTH_URL` / `CREDENTIAL_ENCRYPTION_KEY` / `INTERNAL_API_SECRET` は実値、`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` はプレースホルダーを投入済み。OAuth値は下記の本物のクライアント発行後に差し替えが必要）
- [x] Google OAuth staging専用クライアントの発行・リダイレクトURI登録。`seiton-web-google-client-id` / `seiton-web-google-client-secret` を本物の値に差し替え済み
- [x] Cloud SQL アプリ用ユーザーのパスワード設定（`random_password` でterraform管理。`terraform output -raw seiton_app_db_password` で参照可能）
- [x] GitHub repository variables 設定（`GCP_PROJECT_ID` / `GCP_WORKLOAD_IDENTITY_PROVIDER` / `GCP_DEPLOY_SA_EMAIL`、`gh variable set` で設定済み）※ 2026-10 のデプロイ移管に伴い本リポジトリからは削除し、`sota1235/seiton-deployer` に設定

#### seiton リポジトリ側
- [x] `apps/web/src/app/api/health/route.ts`（Cloud Run ヘルスチェック用）
- [x] `jobs/migration`（`@seiton/db` + `@seiton/credentials-db` のマイグレーションを実行する Cloud Run Job 実装）
- [x] `.github/workflows/deploy-staging.yml`（`workflow_dispatch` による任意ブランチの手動デプロイ）※ 2026-10 に `sota1235/seiton-deployer` へ移管し、本リポジトリからは削除済み
- [x] 実際のデプロイ実行（`workflow_dispatch` で `main` をデプロイ。Build → Push → migration job → Cloud Run deploy → ヘルスチェックまで全ステップ成功。`/api/health` `/login` ともに200を確認済み）
- [ ] ブラウザでの実動作確認（Google ログイン → DB書き込みまで一連の動作。人間による手動確認が必要）

### ✅ フェーズ完了の確認
- `workflow_dispatch` で任意のブランチを指定して staging にデプロイできる
- staging の Cloud Run URL で Google ログインができ、DBへの読み書きが行える
- 別ブランチを再デプロイすると、同一の Cloud Run サービスが上書きされる

---

## Phase 10-B: 本番運用・自動デプロイ・Jobs・Scheduler・slack-app（将来）

### 目的
Google Cloud 上に本番相当の環境を構築し、CI/CD で自動デプロイできる。Phase 10-A の staging 基盤を土台に、production 環境（`terraform/google/seiton-production/` としてプロジェクトレベルで分離）と slack-app・非同期 Jobs を追加する。

### タスク

#### production 環境
- [ ] `terraform/google/seiton-production/` を新設（staging と同じ構成をプロジェクトレベルで分離）
- [ ] production 用 Secret Manager 値の投入・OAuth クライアントの発行

#### Cloud Run デプロイ拡張
- [ ] `apps/slack-app` の Dockerfile 作成・Cloud Run サービスを作成
- [ ] Cloud Run サービス間認証の設定（slack-app → web、Google-signed ID Token）

#### 非同期 Jobs
> スキャンの非同期実行・定期実行は PostgreSQL キュー（pg-boss）で実装済み
> （`docs/spec-scan-async-execution.md`）。scanner の Pub/Sub・Cloud Scheduler は不要になった。
- [x] scanner worker の Cloud Run Service を作成（常駐・内部向け。staging は `seiton-scanner-staging` の Job → Service 置き換え済み。production は未着手）
- [ ] risk-assessment-job の実装・デプロイ（イベント駆動・定期バッチとも pg-boss キュー方式に揃える。定期バッチ: 毎日 3:00 JST）

#### GitHub Actions
- [ ] `main` への push / タグ push での自動デプロイワークフロー（staging / production）
- [x] `main` への push / `v*` タグ push で web / migration / scanner / slack-app の 4 イメージを GHCR に公開する（`.github/workflows/publish-images.yml`。build provenance の attestation 付き。デプロイ側は `gh attestation verify` で検証して取り込む）
- [ ] `apps/slack-app` の build / push / deploy ワークフローを作成
- [ ] `jobs/scanner` `jobs/risk-assessment` の build / push ワークフローを作成
- [ ] 変更差分検知（変更のあったアプリのみビルド）を設定
- [ ] PRコメント（`/deploy-staging`）による staging デプロイトリガー（オプション）

### ✅ フェーズ完了の確認
- `main` への push で staging 環境に自動デプロイされる
- Cloud Run 上で Google ログインができ、スキャン・Inbox・Enrichment の基本フローが動作する
- Cloud Scheduler により自動スキャン・リスク評価が実行される

---

## Phase 11: ノート（Note）による束ね管理

### 目的
複数の Credential を業務的な意味の単位（「決済基盤」「退職者Xの引き継ぎ対象」等）で束ね、メモ書き（テンプレート付き）・管理者・管理チームをグループ単位で管理できるようにする。

> 詳細仕様: `docs/spec-note.md`（実運用フィードバックによる設計変更の経緯は §1 を参照）

### タスク

#### packages/db
- [x] `packages/db/src/schema/notes.ts` を追加（タイトル一意は `WHERE status = 'active'` の部分ユニークインデックス）
- [x] `note-credentials.ts` / `note-admins.ts` / `note-templates.ts` を追加
- [x] `schema/index.ts` の re-export と `relations.ts` のリレーション定義を更新
- [x] マイグレーション `0012_add_notes.sql` / `0013_notes_feedback.sql` / `0014_seed_default_note_template.sql`（スクラッチの PostgreSQL 16 で適用・backfill の冪等性を検証済み）
- [x] `pnpm db:erd` で `docs/erd.svg` を再生成
- [x] `services/note-service.ts` を実装（CRUD・メンバー管理・管理者管理・実効値解決・`assertNoteManageable` によるリソースレベル認可）
- [x] `services/note-template-service.ts` を実装（テンプレート CRUD）
- [x] 単体テスト（note-service / note-template-service）
- [x] `audit-log-constants.ts` に `note` / `note_template` 系の resourceType / action を追加（メンバー変更はノート側・メンバー側の 2 方向記録）

#### packages/shared
- [x] `authorization.ts` に `note` リソースと 6 つのアクションを追加（`note:delete` / `note:manage_templates` は admin のみ）
- [x] デフォルトテンプレート定数（`note-template-default.ts`）を追加（組織作成時に初期データとして投入。プリセット概念は廃止）

#### apps/web（API）
- [x] `/api/notes`（GET / POST）
- [x] `/api/notes/:noteId`（GET / PATCH / DELETE。詳細レスポンスに Credential の機密性・ローテ周期・locationCount を含む）
- [x] `/api/notes/:noteId/credentials`（POST / DELETE）
- [x] `/api/notes/:noteId/admins`（POST / DELETE）
- [x] `/api/notes/:noteId/history`（GET）
- [x] `/api/note-templates`（GET / POST）・`/api/note-templates/:templateId`（PATCH / DELETE）
- [x] `lib/schemas.ts` に Zod スキーマ（`NOTE_LIMITS` と各種スキーマ）を追加
- [x] 各 Route Handler の単体テスト（403 / 404 / 400 / 409 のケースを含む）

#### apps/web（UI）
- [x] `/notes` 一覧画面（検索・フィルタ・作成 Dialog・テンプレート管理 Dialog）
- [x] 作成 Dialog でメモ入力 + テンプレート選択（上書き確認付き）
- [x] `/notes/:noteId` 詳細画面（メタデータ・メモ編集・Credential テーブル・管理者・履歴）
- [x] Credential テーブルで機密性・ローテ周期・最終ローテ・Location 設置数を表示し、Location 未登録を警告バッジで強調
- [x] メンバー追加 Dialog（Credential の検索・複数選択）
- [x] サイドナビに「Notes」を追加
- [x] Credential 詳細画面に「所属ノート」セクションを追加（Location 詳細には表示しない）
- [x] Storybook ストーリー（`Dashboard/Notes/...` 階層）

#### jobs / slack-app
- [ ] Pub/Sub トピック `note-updated` を新設し、web 側で管理チーム・status・メンバー変更時に発行
- [ ] `jobs/risk-assessment` に `note-updated` サブスクライバを追加（対象メンバーの通知先を再解決）
- [ ] Slack リスク通知の通知先をノート管理者・管理チームまで拡張（`resolveEffectiveMetadataBulk` を使用）
- [ ] Slack Enrichment モーダルに「関連ノート（任意）」を `external_select` で追加し `noteId` を Internal API に送信
- [ ] `GET /api/internal/notes`（ノート検索）を追加

### ✅ フェーズ完了の確認
- `/notes` からテンプレートを使ってノートを作成し、複数の Credential を紐付けられる
- ノート詳細の Credential テーブルで機密性・ローテ周期・Location 未登録がひと目でわかる
- ノート管理者・管理チームが実効的な通知先として解決され、Slack 通知が届く（ステップ 7〜8）
- ノート管理者でも org admin でもない member はノートを変更できない（403）

---

## Phase 12: Location サービス / タイプ・Manual インテグレーション廃止

### 目的
Integrations 画面には自動連携（GitHub / AWS / Google Cloud）のみを表示し、手動 Location のダミー「Manual」インテグレーションを廃止する。あわせて Location にも Credential と同様のサービス → タイプ階層（プリセット + 組織カスタム）を導入する。

> 詳細仕様: `docs/spec-location-service-type.md`

### タスク

#### packages/db
- [x] `location_service_presets` / `location_type_presets` / `location_services` / `location_types` スキーマを追加
- [x] `identity_locations` を変更（integration_id nullable 化、integration_type / location_type → service_id / type_id FK、一意インデックス張り替え）
- [x] マイグレーション（プリセット投入・既存データ backfill・manual インテグレーション削除。スクラッチ DB で検証）
- [x] `location-config-service.ts`（有効化 / カスタム CRUD / resolveLocationType / 自動有効化）+ テスト
- [x] `createManualLocation` から manual インテグレーション処理を削除し serviceId / typeId 対応
- [x] seeds に location-presets を追加、`pnpm db:erd` 再生成
- [x] 監査ログ定数（location_service.*）を追加

#### jobs/scanner
- [x] github.ts / gcp.ts の Location 書き込みを resolveLocationType による ID 解決に変更
- [x] Location サービスの自動有効化を組み込み

#### apps/web
- [x] `/api/settings/location-*` 系 API + `/api/location-options` + テスト
- [x] `/settings` を Credential / Location サービスのタブ構成にし、`/settings/location-services` 画面を追加 + Storybook
- [x] 手動 Location 作成 Dialog をサービス → タイプのカスケード選択に変更（カスタムサービス / タイプのインライン作成 UI を含む）
- [x] Credential 作成 Dialog にサービス / キータイプのインライン作成 UI を追加（既存 `/api/settings/services` 系 API を利用）
- [x] Inventory の Location 一覧 / 詳細 / フィルタをサービス / タイプ表示に変更（INTEGRATION_LABELS 廃止）
- [x] Slack メッセージ / Inbox の Location 表示ラベルをサービス名に変更

### ✅ フェーズ完了の確認
- Integrations 画面に「Manual」が表示されない（既存データからも消えている）
- 手動 Location 作成でカスタムサービス / タイプを選択でき、スキャン済み Location もサービス / タイプ表示になる
- スキャンを再実行しても Location が重複せず、新規 Location が正しいサービス / タイプで記録される

---

## Phase 13: サービス定義の Credential / Location 統合

### 目的
credential_services / location_services に分離しているサービス定義を単一の services テーブルに統合し、同じサービス（例: ある SaaS）を「アクセスするための API key の帰属先（Credential）」と「他サービスのキーの置き場（Location）」の両方として扱えるようにする。

> 詳細仕様: `docs/spec-unified-service.md`

### タスク

#### packages/db
- [x] `service_presets` / `services` へのリネームと `location_type_presets` / `location_types` の FK 付け替え（スキーマ + relations）
- [x] マイグレーション 0017（プリセット name マージ・組織ごとの location_services マージ・is_active は OR。スクラッチ DB で 3 パターン検証）
- [x] credential-config-service + location-config-service → `service-config-service.ts` に統合（有効化はキータイプ + ロケーションタイプ両方をコピー、IN_USE は両方をチェック、自己修復同期も両対象）+ テスト統合
- [x] seeds を service-presets に統合、監査ログ定数を `service.*` に統一、`pnpm db:erd`

#### jobs/scanner
- [x] 自動有効化を `autoActivateForIntegration` の 1 回呼びに統一

#### apps/web
- [x] `/api/settings/location-*` 系・`/api/location-options` を services 系 API へ集約（location-types サブリソース新設）+ テスト移設
- [x] Settings をタブなし 1 ページへ戻し、サービス詳細を「キータイプ / ロケーションタイプ」2 セクション化
- [x] options フックを `useServiceOptions` に統合、ServiceTypeSelect のエンドポイント切替、Location ダイアログはロケーションタイプ 0 件のサービスも表示

### ✅ フェーズ完了の確認
- カスタムサービスを 1 回作成すると Credential 作成と手動 Location 作成の両方の選択肢に現れる
- プリセット有効化 1 回でキータイプとロケーションタイプの両方が使える
- 既存データ（credential / location の両側で有効化済みの GitHub 等）がマージ後も正しく参照される
- **デプロイ時は scanner / slack-app イメージの同時再デプロイが必要**（テーブルリネームを含むため）

---

## Phase 14: seiton CLI（ローカル AI エージェント向け）

### 目的
ローカルで動く AI エージェント（Claude Code 等）が seiton を読み書きできる CLI を提供し、「キーを触った直後に台帳を更新する」をエージェントの手順に組み込めるようにする。

> 詳細仕様: `docs/spec-cli.md`（設計時からの変更点は同 §14。主要論点: npm registry で配布し private registry にも出せる・ブラウザログインを 14-1 で提供・member もトークン発行可・トークンのセルフインベントリは後回し・監査ログは `Actor` 判別共用体で記録）

### Phase 14-0: 監査ログの `Actor` 型リファクタリング（完了・#231）

CLI の他の要素を含めず、この変更単体でレビュー・マージできる粒度にする（`docs/spec-cli.md` §7.4）。

#### packages/db
- [x] `src/actor.ts` に共有型 `Actor`（`user` / `api_token` / `slack_user` / `system` の判別共用体）と `isHumanActor()` を追加 + テスト
- [x] `createAuditLog` の引数を `actor: Actor` に変更し、`api_token` に `apiTokenId` が無い / それ以外にある場合は throw する実行時チェック + テスト
- [x] `audit_logs.api_token_id varchar(36)`（nullable・FK なし）のマイグレーション（手書き・journal の `when` は実タイムスタンプ）+ `pnpm db:erd`
- [x] サービス 11 ファイルの `actorType` / `actorId` 引数を `actor: Actor` に統一（重複型定義を削除）
- [x] `onepassword-sync-target-service.ts` の `actorType === 'user'` 分岐を `isHumanActor(actor)` に置換

#### apps/web
- [x] `withAuth` が `authCtx.actor`（この時点では常に `{ actorType: 'user', actorId }`）を提供
- [x] Route Handler の `actorType: 'user', actorId: userId`（約 180 か所）を `actor: authCtx.actor` に置換
- [x] `api/inventory/[nhiId]/route.ts` の `createAuditLog` 直接呼び出しをサービス層へ移す
- [x] 履歴 UI（`audit-history-section.tsx`）のラベルに `api_token` → 「CLI」を追加
- [x] `withInternalAuth` 経由（slack-app）・スキャナの `slack_user` / `system` は各自で `Actor` を組み立てる形に揃える

### Phase 14-1: PAT 認証・ブラウザログイン + 基本コマンド（実装完了・#233 / #235〜#238。公開は未実施）

#### packages/db
- [x] `api_tokens` テーブル（`token_hash` unique・`identifier_hint`・`scope`・`expires_at`・`last_used_at`・`revoked_at`）+ マイグレーション + ERD
- [x] `cli_auth_codes` テーブル（コードのハッシュ・承認内容・`code_challenge`・期限・消費日時）
- [x] `services/api-token-service.ts`（発行・失効・検証・上限 10 個・`last_used_at` の 5 分間引き更新・監査ログ `api_token.create` / `api_token.revoke`）+ テスト
- 見送り: `@seiton/shared` への API レスポンス型の切り出し（`docs/spec-cli.md` §12-5）

#### apps/web
- [x] `withAuth` の PAT 対応（`Authorization: Bearer seiton_pat_...` → `actor: api_token`）・`read` スコープでの書き込み拒否（`TOKEN_SCOPE`）・画面からだけ行う操作の除外（`sessionOnly` → `TOKEN_NOT_ALLOWED`）+ テスト
- [x] `GET /api/me`、`GET / POST /api/settings/api-tokens`、`DELETE /api/settings/api-tokens/:id`
- [x] ブラウザログイン: `/cli/authorize` ページ、`POST /api/cli/auth/authorize` / `exchange`（PKCE。トークンは交換時に作成）+ テスト・E2E
- [x] `/settings` に「API トークン」セクション（一覧・発行ダイアログ（値は 1 回だけ表示）・失効）+ Storybook + E2E（`e2e/api-tokens.spec.ts`）
- [x] 履歴 UI で `api_tokens` を JOIN してトークン名を表示
- [x] ユーザードキュメント `content/docs/cli/setup.md`・`DOC_SECTIONS` に `cli`・`prh.yml` に「API トークン」

#### apps/cli（新規 `@sota1235/seiton-cli`。npm registry で配布）
- [x] パッケージ雛形（`commander` + `zod`、`tsx` 実行、Vitest、oxlint）
- [x] 配布の準備: `esbuild` でのバンドル・公開物の動作確認（`check-package.mjs`）・公開ワークフロー（`publish-cli.yml`。Trusted Publishing で仮置きし、承認後に公開）・公開手順（`docs/release-cli.md`）
- [ ] npm と GitHub の初回設定、最初のバージョンの公開
- [ ] 実際の IAP 環境と、macOS / Windows のキーチェーン・ブラウザ起動での動作確認
- [x] 設定・認証: `config.json`（メタデータ・`proxyAuth`）、キーチェーン保管（`@napi-rs/keyring`）+ ファイルフォールバック、`SEITON_TOKEN`、`auth login`（ブラウザ: PKCE + loopback / `--with-token`）/ `auth logout` / `auth status` / `whoami`
- [x] 前段プロキシ通過（opt-in）: `proxyAuth.mode = gcp-iap-self-signed-jwt`（gcloud のアクセストークンで signJwt・パス単位キャッシュ）/ `static`。`X-Goog-IAP-Generated-Response` の検知 → `PROXY_AUTH`
- [x] 出力・エラー契約: `--format json|table|ndjson`（非 TTY は json）・stderr の `{ error: { code, message, status, details } }`・exit code 0〜8・`--yes` / `--dry-run` / `--quiet` / `--verbose`
- [x] コマンド: `credential` / `location` / `link` / `note` / `task` / `service` / `team` / `user` / `integration`（一覧・スキャン・履歴のみ）
- [x] `schema`・`agent-guide [--skill]`
- [x] `fetch` モックによる単体テスト、E2E での契約テスト（起動した web に対して主要コマンドを実行）

#### インフラ（`sota1235_terraform`）
- [ ] CLI 用 SA（`seiton-cli-iap`）の作成、IAP の `roles/iap.httpsResourceAccessor`、利用者への `roles/iam.serviceAccountTokenCreator`

### Phase 14-2: ブラウザログイン（14-1 に統合）
npm 配布の CLI の最初の体験になるため 14-1 に前倒しした。以降の番号は変えない。

### Phase 14-3: MCP サーバー
- [ ] `seiton mcp`（stdio）。ツールは CLI / `schema` と同じ `CommandDefinition` から作る。`read` スコープ時は書き込みツールを登録しない
- [ ] ユーザードキュメント `content/docs/cli/agents.md`

### Phase 14-4: 運用機能
- [ ] トークンのセルフインベントリ（`seiton` プリセットに keyType `Personal Access Token`、managed Credential、日次アーカイブ）
- [ ] `credential list` の `identifierHint` フィルタ、レート制限

### ✅ フェーズ完了の確認
- 14-0: 既存の全テスト・E2E が通り、監査ログの `actor_type` / `actor_id` の値が変更前と同じ
- 14-1: npm からインストールした CLI で `seiton auth login` をブラウザ承認し、エージェントが「キー発行 → `credential create` → `link create`」を人手なしに完了できる。CLI 経由の操作が履歴に「CLI（トークン名）」と表示される

---

## 現在地・引き継ぎメモ

> **このセクションは作業のたびに更新すること**

### 現在のステータス
- 現在フェーズ: **Phase 13 完了 + インベントリのライフサイクル再編（spec-inventory-lifecycle.md Phase A〜C）実装済み**
- 最終更新: 2026-12-26

### 直近の完了（Phase 14-0 / 14-1: seiton CLI）
- API トークン・ブラウザログイン・CLI（参照 / 登録・更新 / `schema` / `agent-guide`）・npm 公開ワークフローを実装済み（`docs/spec-cli.md`。設計時からの変更点は同 §14）
- 次: `docs/release-cli.md` の初回設定と最初のバージョンの公開、CLI 用 SA の作成（`sota1235_terraform`）、IAP 環境と各 OS のキーチェーンでの動作確認。その後 Phase 14-3（MCP サーバー）

### 直近の完了（インベントリのライフサイクル再編）
- Credential / Location を active / archived の 2 状態 + 発行元同期列（issuer_*）+ 意思列（planned_action）に再編（`docs/spec-inventory-lifecycle.md`。マイグレーション 0026 / 0027）
- 要対応は保存せず導出（Task に 6 種追加）。revoke/削除は「アーカイブ」に統一し、nhi_links はどの操作でも削除しない
- インテグレーション切断（データ保持）は integrations の soft delete（status='disconnected'）になり、検出データとスキャン履歴が残る
- GitHub スキャナのリポジトリ一覧取得失敗時の誤アーカイブを修正（中止方式）。AWS の soft delete を共通ヘルパーに統一
- 次: 同 spec Phase D（Anthropic Admin API インテグレーション）を別 PR で実装する

### 直近の完了（Phase 7: AWS スキャン）
- AWS インテグレーションは AssumeRole ベース（キーを預からない）。接続設定は `integrations.config` の `roleArn` / `region`（非秘密）で、credentials DB・セルフインベントリの対象外
- `jobs/scanner` に `aws.ts` / `aws-fetch.ts` を追加: Secrets Manager → `identity_locations`、IAM Access Key → `identity_credentials`（GCP SA キーと同じパターンで作成のみ・soft-delete 対象外）
- `/integrations` 画面に AWS 接続フロー（ロール ARN + リージョン入力）を追加。E2E は接続・切断とバリデーションのみ（実 AWS は呼ばない）
- GCP→AWS の OIDC 連携を実装済み（`sota1235_terraform` PR #61 / #64 で apply 済み）。Cloud Run の SA が発行する ID トークンで `seiton-scanner-runtime` を assume し、そこから接続先の readonly ロールへ AssumeRole する 2 段構成。長期キーは発行していない
  - **環境変数の設定先は web と scanner job の両方**。「スキャン実行」ボタンは Job を起動せず web のプロセス内で `runScan` を呼ぶため（PR #64 はこの設定漏れの修正）
  - トラストポリシーは `sub` + `oaud` で固定。Cloud Run のメタデータサーバ発行トークンに `azp` が含まれるか未検証のため、確実に存在するクレームのみで縛っている
- 未実装: GetAccessKeyLastUsed による最終使用日の取得、複数リージョンのスキャン（現状は config の 1 リージョンのみ）

### 完了済み
- Phase 0: モノレポ基盤・DB 環境（pnpm workspaces、Drizzle スキーマ、Docker Compose）
- Phase 1: Next.js Web アプリ・Google OAuth 認証
- Phase 2（PR #1 `feature/phase2-integrations`）: Internal API 認証基盤 + `/integrations` 画面 + GitHub App コールバック
- Phase 2（PR #2 `feature/phase2-scanner`）: `jobs/scanner` パッケージ + `POST /api/integrations/:id/scan`
- Phase 2（PR #8 `feat-change-github-integration-sepc`）: GitHub 連携を環境変数ベースに移行
- Phase 3（main ブランチ）: ベースラインポリシーシード + `jobs/risk-assessment` + Inbox API + `/inbox` 画面
- Phase 4（PR #11、マージ済み）: Inventory API + `/inventory` 画面 + 詳細画面 + 手動 Enrichment + Inbox 導線接続
- Phase 5: Slack App・JIT Enrichment（enrichment サービス共通化、Internal API、Slack DM 送信、Bolt ハンドラ、Web UI ボタン）
- 認可基盤（PR #60 `worktree-authz`）:
  - Subject-Action-Resource パターンによる RBAC を `packages/shared/src/authorization.ts` に実装
  - 全 API ルートに `requirePermission()` による認可チェックを追加
  - クライアント側 `PermissionProvider` + `usePermission()` フックを実装
  - `/users` 画面を追加（ユーザー一覧・ロール変更）
  - `PATCH /api/users/:userId` エンドポイントを追加（ロール変更 API）
  - `packages/db/src/services/user-service.ts` にユーザーサービス層を追加
  - サイドナビに Teams / Users リンクを追加
- Phase 10-A: 任意ブランチを共有 staging 環境（Cloud Run）に手動デプロイする仕組み
  - `sota1235_terraform` リポジトリに `terraform/google/seiton-staging/` を新規作成し `terraform apply` 済み（GCPプロジェクト・Cloud Run・Cloud SQL・Artifact Registry・Secret Manager・Workload Identity 一式）
  - Secret Manager に実値投入済み（`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` はプレースホルダー、本物のOAuthクライアント発行後に差し替えが必要）
  - Cloud Run サービス自体は現時点でダミーイメージ（`gcr.io/cloudrun/hello`）のままのため `Ready` にはならない。`deploy-staging.yml` で実イメージをデプロイすれば解消する見込み
  - `apps/web/src/app/api/health/route.ts`（Cloud Run ヘルスチェック用）
  - `jobs/migration`（`@seiton/db` + `@seiton/credentials-db` のマイグレーションを実行する Cloud Run Job）
  - `.github/workflows/deploy-staging.yml`（`workflow_dispatch` による任意ブランチの手動デプロイ）

### オープン PR
- PR #60 `worktree-authz`: 認可基盤（RBAC）とユーザーロール管理機能

### 次にやること
Phase 12（Location サービス / タイプ・Manual インテグレーション廃止）の実装が完了（ブランチ `claude/note-feature-spec-a6ld1v`）。
- マイグレーション 0016 はスクラッチ PostgreSQL 16 で検証済み（スキャナ / 手動 / other 混在データの backfill、manual インテグレーション削除、部分ユニークインデックス、シード冪等性）
- Settings は Credential / Location サービスのタブ構成に変更。作成ダイアログからのカスタムサービス / タイプのインライン作成は Credential・Location 両方に導入済み（権限は `settings:create`）
- セルフレビュー指摘 19 件を修正済み（soft-delete と IN_USE / 一意性の整合、トランザクション化、競合ハンドリング、プリセットタイプの自己修復同期、エラー表示、ルートテスト追加、key 定数化ほか）
- staging デプロイ済み（Run #14）・動作確認済み
- 実運用フィードバックにより **Phase 13（サービス定義の Credential / Location 統合）** を実装完了（`docs/spec-unified-service.md`、PR #122 マージ済み）
  - マイグレーション 0017 はスクラッチ PostgreSQL 16 で検証済み（両側プリセット有効化のマージ / 同名カスタムのマージ + プリセット昇格 / 片側のみの行の ID 維持コピー / is_active OR / location_type_presets・location_types・identity_locations の付け替え / フレッシュ DB での 0000→0017 + seed）
- staging デプロイの 4 イメージ一括化（PR #125 マージ済み）
  - `deploy-staging.yml` が web / migration / scanner / slack-app の 4 イメージをビルドし、同じコミットのイメージを一括デプロイする（スキーマ非互換のマイグレーションで旧イメージが壊れる問題への恒久対応）
  - `apps/slack-app/Dockerfile` 新規追加、`jobs/scanner/Dockerfile` に `@seiton/credentials-db` / `@seiton/shared` を追加
  - Secret Manager の `seiton-slack-app-default-organization-id` に値投入済み。組織 ID は Settings ページ（`/settings/services`）で確認できる（同 PR で表示を追加）
  - Run #25 で staging デプロイ成功を確認済み（migration 実行 → 4 イメージデプロイ → ヘルスチェック）

### 将来課題（記録）
- Credential 側スキャナ解決の name ベース → key ベース統一（spec-location-service-type.md §11 #4）

Phase 11（ノートによる束ね管理）は PR #121 でマージ済み：
- 完了: DB スキーマ + マイグレーション（0012 / 0013）+ ERD、note-service / note-template-service + テスト、RBAC / 監査ログ定数、`/api/notes` `/api/note-templates` 系 API + テスト、UI（一覧・詳細の Credential テーブル・テンプレート管理・Storybook）
- 実運用フィードバックで設計変更済み: ノートの機密性・ローテ周期を廃止（Credential テーブル表示に変更）、Location 束ねを廃止、メモテンプレート追加（詳細は spec-note.md §1）
- 残り: `note-updated` Pub/Sub + risk-assessment 組み込み、Slack Enrichment のノート選択（Phase 6 の Pub/Sub 基盤が前提）

並行して Phase 6（Slack リスク通知）に着手する：
1. `docker-compose.yml` に Google Cloud Pub/Sub エミュレータを追加
2. `nhi-detected` / `risk-flagged` / `enrichment-completed` トピックをセットアップ
3. risk-assessment-job から `risk-flagged` を発行するよう更新
4. slack-app の `risk-flagged` サブスクライバを実装
5. リスク通知 Block Kit メッセージと Slack アクションハンドラの実装

### 既知の注意点
- Next.js は v16（最新版）を使用すること
- Slack App は HTTP モード（Socket Mode 不使用）で実装すること
- NHI の値そのものは DB に保存しない（`identifier_hint` のみ）
- `apps/web` の tsconfig は `exactOptionalPropertyTypes: false`（NextAuth v5 互換のため）
- `jobs/scanner` の Dockerfile はリポジトリルートをビルドコンテキストとして使用すること
- `vitest.config.ts` に `@/` エイリアスを追加済み（`apps/web/vitest.config.ts`）
- `apps/slack-app` は `@seiton/db` に依存しない（全て Web Internal API 経由）
- DM 送信は Web 側（`@slack/web-api`）で行い、slack-app はインタラクションのみ処理する
- Internal API 認証は開発環境で Bearer トークン（`INTERNAL_API_SECRET`）、本番は Google-signed ID Token（Phase 10 で対応）
- `enrichment-completed` Pub/Sub 発行は Phase 6 で対応
- staging インフラ（`terraform/google/seiton-staging/`）は `terraform apply` 済み・Secret Manager にも値投入済み。残タスクは Google OAuth staging用クライアントの発行（プレースホルダーからの差し替え）と GitHub repository variables 設定
- `google_sql_database_instance` は `db-f1-micro` のような shared-core tier を使う場合 `settings.edition = "ENTERPRISE"` を明示すること（新規プロジェクトのデフォルト `ENTERPRISE_PLUS` では非対応でエラーになる）
- `google_cloud_run_v2_service` / `google_cloud_run_v2_job` は `deletion_protection` がデフォルト `true`。tainted 状態からの置き換えでは「先にdeletion_protection=falseへ更新」が必要になるため、`terraform untaint` してから設定変更を適用するとよい
- `google_sql_user`（PostgreSQL）はパスワード必須で作成される。tfstateに平文が残るのは許容し `random_password` で生成すること
- 認可モデルは `packages/shared/src/authorization.ts` に一元定義。新しいリソースやアクションを追加する場合はここを更新すること
- ユーザーのロール情報は Auth.js セッション（`session.user.role`）に含まれ、`next-auth.d.ts` で型拡張済み
