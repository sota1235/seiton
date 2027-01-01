# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## プロジェクト概要

**seiton** は Non-Human Identity (NHI)（APIキー・サービスアカウント等）のライフサイクルを管理するプラットフォーム。外部サービス（対応サービスは下記 `scanner-job` を参照）をスキャンし、発見した NHI を半自動で棚卸しする。

## 現在の状況

- 進捗と次にやることは `docs/IMPLEMENTATION_PLAN.md` の「現在地・引き継ぎメモ」セクションを正とする（ここには書かない）。フェーズ完了時に同セクションを更新すること。

## アーキテクチャ

pnpm workspaces モノレポ構成：

```
seiton/
├── apps/
│   ├── web/          # Next.js 16 (App Router) + Tailwind CSS
│   ├── slack-app/    # Slack Bolt for Node.js (HTTP モード)
│   ├── cli/          # seiton CLI（`/api/*` の HTTP クライアント。使い方は apps/cli/README.md）
│   └── extension/    # Chrome 拡張 (WXT / MV3)。SaaS 管理画面からの半自動同期
├── packages/
│   ├── db/           # Drizzle ORM スキーマ・サービス層（全サービス共通）
│   ├── credentials-db/ # インテグレーション認証情報を暗号化保存する分離 DB
│   ├── github-issues/ # Issue 用の GitHub API クライアント（web と scanner で共用）
│   ├── onepassword/  # 1Password への接続とエラーの文言（web と scanner で共用）
│   ├── queue/        # スキャンキュー（pg-boss / PostgreSQL）
│   └── shared/       # 共通型定義・ユーティリティ
├── formal/           # 破られてはいけない判定の形式検証（Lean）
└── jobs/
    ├── scanner/      # 外部サービスのスキャン worker（呼び出し駆動ドレイン。Cloud Run Service・min=0）
    └── migration/    # DB マイグレーション + シード実行（Cloud Run Job）
```

### サービス間の責務

| サービス | 役割 |
|---|---|
| `web` | Web UI + Internal API の提供 |
| `slack-app` | Slack との双方向通信。受信イベントを web の Internal API に委譲 |
| `extension` | API スキャン不可の SaaS（Notion 等）の管理画面から credential を半自動同期。web の `/api/extension/*` を利用 |
| `scanner-job` | 外部サービス（GitHub / Google Cloud / AWS / Cloudflare / 1Password / Anthropic / OpenAI / Devin）を横断スキャンし `identity_credentials` / `identity_locations` に保存。PostgreSQL キュー（pg-boss）を**呼び出し駆動でドレイン**する（常駐ポーリングはしない）。Cloud Scheduler が `POST /drain`（2 分毎）と `POST /enqueue/daily`（毎日 2:00 JST）を叩いて駆動し、期限の Slack 通知（`POST /notify/daily`、毎日 9:00 JST）と外部の Issue との同期（`POST /sync/issues`、5 分毎）も担う。漏洩の Slack 通知は `/drain` のたびに送る。待機中は min=0 に縮小する（`docs/specs/spec-scan-async-execution.md` §7） |

## 技術スタック

- **フレームワーク**: Next.js 16 (App Router)
- **言語**: TypeScript
- **UI**: Tailwind CSS + 自前の共通部品（`apps/web/src/components/ui/`）
- **ORM**: Drizzle ORM（スキーマ定義は `packages/db/src/schema/`）
- **DB**: PostgreSQL 16（ローカルは Docker。アプリ DB `seiton_dev` と credentials DB `seiton_credentials` の 2 つ）
- **キュー**: pg-boss（PostgreSQL）
- **認証**: Auth.js (NextAuth v5) + Google OAuth（GitHub OAuth は未使用）
- **バリデーション**: Zod
- **Slack**: Slack Bolt for Node.js（Socket Mode 不使用・HTTP モード）
- **パッケージマネージャ**: pnpm workspaces

## 開発コマンド

```bash
# 環境変数（初回のみ。値は .env.example のコメントを参照）
cp .env.example .env

# ローカル DB 起動（seiton_dev / seiton_credentials の 2 つが作成される）
docker compose up -d

# DB マイグレーション（アプリ DB / credentials DB）
pnpm db:migrate
pnpm credentials-db:migrate

# DB シード（サービスプリセット登録）
pnpm db:seed

# 画面から配る Chrome 拡張の zip を作る（任意。なければ画面に「配布していません」と出る）
pnpm extension:package

# 全サービス開発サーバー起動
pnpm dev

# ビルド
pnpm build

# Lint / 型チェック / 単体テスト
pnpm lint
pnpm typecheck
pnpm test

# Storybook 開発サーバー起動
pnpm storybook

# Storybook 静的ビルド
pnpm storybook:build
```

## ステージング環境へのデプロイ

任意のブランチを共有 staging 環境（Cloud Run）にデプロイできる。デプロイは別リポジトリ **`sota1235/seiton-deployer`**（private）の `Deploy to Staging` ワークフローで行い、このリポジトリには GCP への認証経路を置かない（このリポジトリは public のため）。

```bash
gh workflow run deploy-staging.yml -R sota1235/seiton-deployer \
  -f branch=<デプロイするブランチ名> \
  -f skip_migration=false

# 実行状況の確認
gh run list -R sota1235/seiton-deployer --workflow=deploy-staging.yml
```

ワークフローの入力・処理の流れ・権限の構成は seiton-deployer の README を参照。

**注意事項**

- staging は共有環境が 1 つのみ。同時デプロイは直列化されるが、他の人のデプロイを上書きするため実行前に確認すること
- 破壊的な DB マイグレーションを含むブランチをデプロイすると、他ブランチの動作確認に影響する
- web / migration / scanner / slack-app の 4 イメージは同じコミットから一括でビルド・デプロイされる（スキーマ非互換のマイグレーションで旧イメージが壊れるのを防ぐため）。migration job の実行後に web 等を出すため、新しいコードが古いスキーマに当たる時間はない
- `skip_migration=true` にすると**シード（プリセット投入）もスキップされる**ため、プリセット追加を含むブランチでは false にすること
- 各 Dockerfile（`apps/web/Dockerfile` ほか）はこのリポジトリで管理している。ビルドの build-arg（`GIT_COMMIT_SHA` 等）を変更する場合は seiton-deployer 側と、GHCR に公開する `.github/workflows/publish-images.yml` も合わせて修正する
- インフラ（GCP プロジェクト・Cloud Run・Cloud SQL・Workload Identity 等）は `sota1235_terraform` リポジトリの `terraform/google/seiton-staging/` で管理されている

## ユーザー向けドキュメント

利用者向けのセットアップ手順・機能ガイドは `apps/web/content/docs/**/*.md` に置き、web アプリの `/docs` ルートで配信する（方針・詳細は `docs/specs/spec-user-docs.md` を参照）。リポジトリルートの `docs/` は開発者向けスペック専用のため、ユーザー向けコンテンツを置かないこと。

### ドキュメントの更新が必須になるケース

**以下のいずれかに当てはまる変更を行った PR では、対応するドキュメントの更新を同じ PR に含めること。** ドキュメントは「今デプロイされている画面」の説明であり、コードと同一コミットでデプロイされる前提で運用している（`docs/specs/spec-user-docs.md`）。片方だけ変わると利用者を誤った手順に誘導することになる。

- 画面・ダイアログの**項目名やラベル**を変更した（ドキュメントは項目名で手順を説明している）
- 入力項目の**追加・削除**、必須／任意の変更
- 操作フロー（ボタンの位置・順序・遷移先）の変更
- インテグレーションが**外部サービスに要求する権限・API・ロール**の変更（スキャン対象の追加を含む）
- 破壊的操作（切断・削除）の**挙動やデータの残り方**の変更
- UI のバグ修正で、ドキュメントに書いた挙動が実は誤りだったと判明した場合

### コードとドキュメントの対応表

変更したファイルから、更新すべきドキュメントを引くこと。

| 変更したコード | 更新するドキュメント |
|---|---|
| `integrations/components/credential-forms.tsx`（GitHub フォーム） | `integrations/github.md` |
| `integrations/components/credential-forms.tsx`（GitHub フォーム。GitHub Issues と共用）・`integrations/components/issue-repository-dialog.tsx`・`integrations/components/integrations-tabs.tsx`（タブ名）・`inbox/components/task-row.tsx`・`inbox/create-issue-action.ts`（Issue の作成）・`inbox/components/unlink-issue-dialog.tsx`・`packages/github-issues/src/index.ts`（要求する権限・リポジトリの条件）・`apps/web/src/lib/issue-content.ts`（Issue に書く内容）・`jobs/scanner/src/issue-sync.ts`（同期の動作） | `integrations/github-issues.md` |
| `apps/web/src/components/issue-labels-dialog.tsx`・`teams/[teamId]/components/team-issue-labels*.tsx`・`packages/db/src/services/issue-rule-service.ts`（ラベルの決まり方）・`packages/shared/src/issue-labels.ts`（接続先ごとの条件） | `integrations/issue-labels.md` |
| `integrations/components/credential-forms.tsx`（GCP フォーム） | `integrations/google-cloud.md` |
| `integrations/components/credential-forms.tsx`（Cloudflare フォーム） | `integrations/cloudflare.md` |
| `integrations/components/credential-forms.tsx`（AWS フォーム） | `integrations/aws.md` |
| `integrations/components/credential-forms.tsx`（1Password フォーム） | `integrations/1password.md` |
| `integrations/components/credential-forms.tsx`（Claude フォーム） | `integrations/anthropic.md` |
| `integrations/components/credential-forms.tsx`（OpenAI フォーム） | `integrations/openai.md` |
| `integrations/components/credential-forms.tsx`（Devin フォーム） | `integrations/devin.md` |
| `integrations/components/onepassword-sync-targets-dialog.tsx`（同期対象の管理） | `integrations/1password.md` |
| `integrations/[id]/components/delete-integration-dialog.tsx`（切断ダイアログ）・`integration-overview.tsx`（切断セクション） | `integrations/disconnect.md` |
| `integrations/components/integration-list.tsx`（一覧の行）・`integrations/[id]/components/integration-header.tsx`（詳細ヘッダー） | `integrations/github.md` ほか各サービスの「接続後」の手順・`integrations/scan-logs.md` |
| `integrations/components/owner-labels-dialog.tsx`・`jobs/scanner/src/location-owners.ts`（スキャン履歴に残す内容）・`packages/shared/src/owner-labels.ts`（ラベルの照合）・`packages/db/src/services/location-owner-service.ts`（管理者の追加・削除）・`inventory/components/admin-list-section.tsx`（ラベルから設定した管理者の表示） | `integrations/owner-labels.md` |
| `integrations/components/extension-download-section.tsx`・`apps/extension/src/entrypoints/**/*.tsx`（拡張の画面・更新の案内）・`apps/extension/src/lib/prompt-card.ts`・`sync-prompt.ts`（同期の案内の文言と出す時期）・`apps/extension/src/adapters/registry.ts`（対応するページ） | `integrations/chrome-extension.md` |
| `integrations/components/aws-config-dialog.tsx`（接続設定の編集） | `integrations/aws.md` |
| `packages/db/src/services/managed-inventory-service.ts`（切断時のデータ処理） | `integrations/disconnect.md` |
| `jobs/scanner/src/github*.ts`（スキャン対象・呼び出す API） | `integrations/github.md` |
| `jobs/scanner/src/gcp*.ts`（スキャン対象・呼び出す API） | `integrations/google-cloud.md` |
| `jobs/scanner/src/cloudflare*.ts`（スキャン対象・呼び出す API） | `integrations/cloudflare.md` |
| `jobs/scanner/src/aws*.ts`（スキャン対象・必要な IAM 権限） | `integrations/aws.md` |
| `jobs/scanner/src/onepassword*.ts`（スキャン対象・同期候補の検出挙動）・`packages/onepassword/src/index.ts`（接続のエラーの文言） | `integrations/1password.md` |
| `jobs/scanner/src/anthropic*.ts`（スキャン対象・呼び出す API・状態同期） | `integrations/anthropic.md` |
| `jobs/scanner/src/openai*.ts`（スキャン対象・呼び出す API・状態同期） | `integrations/openai.md` |
| `jobs/scanner/src/devin*.ts`（スキャン対象・呼び出す API・必要な権限・状態同期） | `integrations/devin.md` |
| `settings/components/service-settings-view.tsx` ほかサービス設定系 | `settings/services.md` |
| `settings/components/api-token*.tsx`・`create-api-token-dialog.tsx`・`apps/web/src/components/api-token-fields.tsx`（API トークンの発行・失効）・`apps/web/src/lib/api-auth.ts`（トークンのエラーコード・スコープ）・`apps/web/src/lib/api-rate-limit.ts`（回数の上限） | `settings/api-tokens.md` |
| `settings/components/join-policy-form.tsx`・`users/components/*.tsx`（招待・組織から外す）・`settings/organization/page.tsx`（参加のしかた）・`packages/db/src/services/sign-in-service.ts`（ログイン時の組織の判定）・`invitation-service.ts`・`user-service.ts`・`(auth)/login/page.tsx`（拒否の理由。`apps/web/src/app/` 起点） | `settings/joining.md` |
| `settings/components/slack-notification-*.tsx`（Slack 通知の設定）・`settings/components/deadline-dm-section.tsx`（管理者への DM）・`teams/[teamId]/components/team-slack-channels*.tsx`（チームの通知チャンネル）・`jobs/scanner/src/deadline-notification.ts`・`leak-notification.ts`（通知の内容）・`packages/db/src/services/credential-deadline-service.ts`・`leak-notification-service.ts`（通知の対象） | `settings/slack-notification.md` |
| `apps/cli/src/commands/*.ts`（コマンド・ログイン方法）・`packages/db/src/services/cli-login-service.ts`（ログインの期限・更新・自動の失効）・`apps/cli/package.json`（必要な Node.js）・`apps/web/src/app/cli/authorize/*.tsx`（承認画面） | `cli/setup.md`（あわせて `apps/cli/README.md`） |
| `apps/cli/src/mcp.ts`・`apps/cli/src/commands/mcp.ts`（MCP のツール・起動方法） | `cli/agents.md`（あわせて `apps/cli/README.md`） |
| `inventory/components/credential-fields.tsx` / `create-*-dialog.tsx`・`packages/shared/src/secret-value.ts`（拒否するキーの値の形）・`apps/web/src/lib/secret-input.ts` | `inventory/manual-registration.md` |
| `inventory/credentials/[credentialId]/components/replace-key-dialog.tsx`・`undo-replacement-dialog.tsx`・`packages/db/src/services/credential-replacement-service.ts`（引き継ぐ内容・条件） | `inventory/replace-key.md` |
| `inbox/components/request-input-dialog.tsx`・`inbox/components/task-row.tsx`（入力の依頼の状態）・`apps/web/src/lib/input-request.ts`（依頼できる相手・エラーの文言）・`apps/web/src/lib/slack-messages.ts`（DM の内容）・`apps/slack-app/src/`（DM のボタンと入力モーダル） | `inventory/request-input.md` |
| `inbox/components/leak-*.tsx`・`inbox/leaks/[leakId]/page.tsx`（漏洩箇所・対応不要にする）・`apps/web/src/lib/leak.ts`（案内の文言・理由）・`packages/db/src/services/leak-task-service.ts`（漏洩のタスクに出す条件） | `inventory/leaked-keys.md` |
| `inventory/components/credential-table.tsx`（一覧の名前列・検索）・`inventory/credentials/[credentialId]/components/credential-edit-form.tsx`（名前の編集） | `inventory/manual-registration.md`（Credential の名前） |
| `inventory/components/location-table.tsx`（一覧の名前列・検索）・`inventory/[nhiId]/components/location-edit-form.tsx`（名前の編集） | `inventory/manual-registration.md`（Location の名前） |
| `jobs/scanner/src/*.ts` / `packages/db/src/services/managed-inventory-service.ts`（Credential 名の自動生成規則） | `inventory/manual-registration.md`（自動検出された Credential の名前） |
| `jobs/scanner/src/location-name.ts` ほか各スキャナ（Location 名の自動生成規則） | `inventory/manual-registration.md`（自動検出された Location の名前）・`integrations/1password.md` |
| `integrations/history/page.tsx`・`integrations/[id]/history/page.tsx`・`apps/web/src/lib/audit-log-format.ts`（接続の履歴に出す操作名と項目） | `integrations/change-history.md` |
| `integrations/[id]/scan-logs/**`（スキャン履歴ページ・一覧/詳細 UI） | `integrations/scan-logs.md` |
| `jobs/scanner/src/scan-log-collector.ts` / `packages/db/src/services/scan-log-service.ts`（ステータス・保持期間） | `integrations/scan-logs.md` |

（パスは `apps/web/src/app/(dashboard)/` および `apps/web/content/docs/` 起点）

新しく `DocsLink` を設置した場合は、この表にも行を追加すること。

### 実装ルール

- ドキュメントの slug（ファイルパス）は UI からリンクされる契約。リネイムする場合は `apps/web/next.config.ts` の `redirects` を必ず追加する
- UI からの導線は `DocsLink` コンポーネント（`apps/web/src/components/docs-link.tsx`）を使う（新しいタブで開き、入力途中のフォームを失わせない）
- 新しいディレクトリを追加した場合は `apps/web/src/lib/docs.ts` の `DOC_SECTIONS` にも登録する（未登録でも一覧の「その他」に出るが、意図した並び順にはならない）
- スクリーンショットは `apps/web/public/docs/` に配置する

### 用語・表記の統一

**画面のラベルをドキュメントで参照するときは、UI の文言をそのまま書き写すこと。** 意味が同じでも言い換えない（例: フォームが「ローテーション間隔（日）」なら、ドキュメントも「ローテーション期限」ではなくそのまま書く）。

表記揺れは `pnpm lint:docs`（textlint + prh）で機械的に検出する。辞書は `prh.yml` で管理しており、**UI ラベルを変更したときは辞書の該当エントリも更新すること**。新しい用語を導入する場合も辞書に追加して以後の揺れを防ぐ。

```bash
pnpm lint:docs        # 表記揺れをチェック
pnpm lint:docs:fix    # 自動修正できるものを修正
```

## プリセットサービスの管理

プリセットサービス（`packages/db/src/seeds/service-presets-catalog.ts`）を点検・更新・追加するときは、`preset-maintenance` skill（`.claude/skills/preset-maintenance/SKILL.md`）に従うこと。発行元の公式ページで確かめた内容だけを書き、確認先と確認日を同じディレクトリの `sources.json` に残す。

## ER 図の管理

- DB スキーマ（`packages/db/src/schema/`）を変更した場合は、`pnpm db:erd` を実行して `docs/erd.svg` を再生成し、同じコミットまたは PR に含めること

## 重要な設計ルール

- **NHI の値は DB に保存しない** — `identifier_hint`（末尾4文字等）のみ保存。web の API は、ボディにキーの値が紛れていれば拒否する（`docs/specs/spec-web.md` §3）
- **マルチテナント** — 全クエリに `organization_id` を付与して論理分離
- **スキャンの取得失敗と 0 件を区別する** — 見つからなかった Location はアーカイブされるため、取得の失敗を空の配列で返さない。失敗した範囲はアーカイブの対象から外し、統合テストで確かめる（`docs/guides/testing.md`）
- **Slack App は HTTP モード** — Socket Mode は使用しない（Cloud Run スケールアウト対応のため）
- **サービス間認証** — slack-app → web は Google-signed ID Token で認証
- **スキーマ** — 詳細は `docs/specs/spec-database.md` を参照

## ローカル DB への接続

- ローカルの PostgreSQL に直接クエリを実行する場合は `psql` ではなく **`pgcli`** を使うこと
  ```bash
  pgcli postgresql://postgres:postgres@localhost:5432/seiton_dev
  ```

## DB 処理の指針

- **マイグレーションは手書きで追加する** — drizzle のスナップショットは 0006 で凍結されており、`pnpm db:generate` は既存テーブルを新規作成と誤認するため使えない。`packages/db/drizzle/` に SQL を書き、`meta/_journal.json` に entry を手で追記する
  - **journal の `when` は「直前 + 1 日」で決めない**こと。並行ブランチが同じ値を取ると、drizzle は適用済み最大値より大きい `when` だけを適用するため、片方のマイグレーションが無言でスキップされる（実際に 2 回発生した）。既存最大値より大きく、かつ他ブランチと被りにくい値（例: 作成時点の実タイムスタンプ）を使う
- **複数テーブルへの書き込みはトランザクションで囲む** — 削除・更新が複数テーブルに跨る場合は `db.transaction()` を使用し、途中で失敗してもデータ不整合が発生しないようにすること。監査ログも変更と同じトランザクションで記録する（`createAuditLog` に `tx` を渡さないと型エラーになる）
- **サービス層（`packages/db/src/services/`）に DB 操作を集約** — Route Handler では直接 INSERT/UPDATE/DELETE を行わず、サービス関数を通じて実行する。監査ログの記録もサービス層で行う（`pnpm lint` が検査する）

## 画面のデザイン

**`apps/web` の画面を作る・変える・レビューするときは、最初に `ui-design` skill（`.claude/skills/ui-design/SKILL.md`）を読み、`docs/guides/design-system.md` のルールに従うこと。**

- 部品は `apps/web/src/components/ui/`、色は `globals.css` のトークンを使う。`<button>` や `text-gray-500` を直接書かない（`pnpm lint` が検査する）
- 既存の違反は `apps/web/eslint-suppressions.json` に件数で記録してある。件数を増やして lint を通さないこと。減ったら `pnpm --filter @seiton/web lint:prune` で更新する

## Storybook 規約

- **配置**: コンポーネントと同じディレクトリに `*.stories.tsx` として配置
- **フォーマット**: CSF3 + `tags: ['autodocs']`
- **title 命名**: ページ階層に対応（例: `Dashboard/Integrations/ComponentName`）
- **対象**: クライアントコンポーネント（`'use client'`）を優先。サーバーコンポーネントは presentational 部分を切り出した上でストーリー化
- 詳細は `docs/guides/storybook.md` を参照

## Push 前チェック

**コードを push する前に、必ず以下のコマンドをすべてローカルで実行して通過することを確認すること：**

```bash
# Lint チェック
pnpm lint

# 型チェック
pnpm typecheck

# 単体テスト
pnpm test
```

**`apps/web` の画面・API を変更した場合は、加えて E2E テストも実行すること：**

```bash
pnpm test:e2e
```

**`packages/db`・`packages/queue`・`jobs/scanner` を変更した場合は、実 DB の統合テストも実行すること**（ローカル PostgreSQL が必要。準備は「E2E テスト」と同じ）：

```bash
pnpm test:integration
```

**デモモード（`apps/web/src/lib/demo-mode.ts`・`apps/web/src/proxy.ts`）、デモデータ（`packages/db/src/seeds/demo/`）、Task の種別を変更した場合は、デモの E2E も実行すること**（準備は `docs/guides/demo.md`）：

```bash
pnpm test:e2e:demo
```

**ログイン時の組織の判定（`packages/db/src/services/sign-in-decision.ts`）、未ログインの人の入口の判定（`apps/web/src/lib/page-access.ts`）、`formal/` を変更した場合は、形式検証も実行すること**（Lean が必要。判定は TypeScript と Lean の両方を直す。`docs/guides/formal-verification.md`）：

```bash
pnpm test:formal
```

**`apps/web/content/docs/` 配下のドキュメントを変更した場合は、表記揺れチェックも実行すること：**

```bash
pnpm lint:docs
```

**`.github/workflows/` を変更した場合**は、`Lint Workflows` ワークフローが jactionlint（構文・式・shell、セキュリティ・ポリシー）・ghalint（権限やタイムアウト等の運用ポリシー）・zizmor（セキュリティ監査）で検査する。手元で確認するには：

```bash
go install github.com/jdx/jactionlint/v2/cmd/jactionlint@latest && jactionlint
go install github.com/suzuki-shunsuke/ghalint/cmd/ghalint@latest && ghalint run
pipx run zizmor --persona=regular .github/workflows/
```

アクションは**フルコミット SHA で固定**し、`# vX.Y.Z` のコメントを添えること（ghalint / zizmor が強制する）。ジョブには `permissions` と `timeout-minutes` を必ず指定する。

CI で初めて気づくのではなく、ローカルで事前に解決することで手戻りを最小化する。

## テスト方針

- **新しいロジックを実装する際は、必ず単体テストも同時に実装すること**
- **テストを書く・直すときは、最初に `docs/guides/testing.md` を読むこと**（どの層で確かめるか、重複させないもの、意味のないテストの例）。特に次の 3 つを守る
  - where 句（`organization_id` 等）は、DB をモックした単体テストでは検証できない。ID を受け取るサービス関数・API を足したら、組織の分離のテスト（`packages/db/src/services/tenant-isolation.integration.test.ts`・`apps/web/e2e/tenant-isolation.spec.ts`）に足す
  - 書いたテストは、守るはずの行を一度壊し、落ちることを確かめる
  - 全ルート共通の処理（未ログインの 401 など）を、Route ごとに繰り返さない
- テストフレームワーク: **Vitest**（`vitest.config.ts` は各パッケージに配置）
- テストファイルの配置: 実装ファイルと同じディレクトリに `*.test.ts` として配置
- テスト実行コマンド:
  ```bash
  # 全パッケージのテストを実行
  pnpm test

  # 特定パッケージのみ実行
  pnpm --filter @seiton/scanner run test

  # カバレッジ付きで実行（全パッケージ）
  pnpm test:coverage
  ```
- モックのポイント（ESM + Vitest 環境）:
  - `vi.mock()` はホイストされるため、モック変数は `vi.hoisted()` で定義すること
  - 同一モジュール内の関数呼び出しを `vi.spyOn` でインターセプトすることはできない（ESM の制約）
  - クラスのモックは arrow function ではなく通常の function コンストラクタを使うこと

### E2E テスト（apps/web）

- **画面・操作・API に影響する変更を行う際は、E2E テストの追加・修正も同時に行うこと**
  - 新しい画面や操作フローを追加した → 対応する E2E テストを追加する
  - 既存の操作フローやラベルを変更した → 既存の E2E テストを追随させる（壊れたテストを `test.skip` で放置しない）
  - UI のバグを修正した → 再発を検知できる E2E テストを追加する
  - **E2E が落ちたとき、テスト側の回避策（`page.reload()`・待機の追加・アサーションの緩和）で通す前に、アプリ側のバグでないかを必ず確認すること**（実際に、保存のたびにパネルが再マウントされ編集内容が失われるバグを `page.reload()` が覆い隠していた事例がある）
- フレームワーク: **Playwright**（設定: `apps/web/playwright.config.ts`、テスト: `apps/web/e2e/*.spec.ts`）
- 認証は Google OAuth のみのため、E2E では OAuth フローを通さず、`next-auth/jwt` の `encode` でセッション Cookie を直接発行して Playwright の storageState に注入する（`apps/web/e2e/global-setup.ts`）。テスト用の組織・ユーザーも global-setup が DB に upsert する
- 実行にはローカル PostgreSQL（マイグレーション適用済み）が必要。web サーバー（`next dev`）は Playwright が自動起動する:
  ```bash
  docker compose up -d
  pnpm db:migrate
  pnpm credentials-db:migrate   # インテグレーション系テストが credentials DB を使用する
  pnpm db:seed
  pnpm test:e2e        # ルートから実行（apps/web 内では pnpm test:e2e / test:e2e:ui）
  ```
- 接続先等は環境変数で上書き可能: `E2E_DATABASE_URL` / `E2E_CREDENTIALS_DB_URL` / `E2E_PORT` / `E2E_AUTH_SECRET` / `E2E_CHROMIUM_PATH`（Playwright 管理外の Chromium バイナリを使う場合）
- **CI は本番ビルド（`next start`）に対して実行する**。`next dev` は初回コンパイルの遅延と StrictMode による effect の二重実行で flaky の原因になるため。ローカルの既定は `next dev` で、CI と同じ構成で再現するには `pnpm --filter @seiton/web build` の後に `E2E_SERVER_MODE=start pnpm test:e2e` を実行する
- テストの前提データ（サービス・Credential 等）は `e2e/helpers.ts` の API ヘルパーで作成し、テスト対象の操作のみを UI で実行する。並列実行で干渉しないよう、エンティティ名は `uniqueName()` で一意にすること
- CI では `.github/workflows/ci.yml` の `E2E Test` ジョブ（Postgres サービスコンテナ使用）で実行される
- E2E は `pnpm test`（単体テスト）には含まれない

#### Playwright ベストプラクティスの遵守

**E2E テストは [Playwright 公式のベストプラクティス](https://playwright.dev/docs/best-practices)に従って書くこと。**

- **ユーザーから見える振る舞いをテストする** — 内部 state や実装詳細ではなく、画面に表示される内容・遷移・操作結果を検証する
- **ロケータはユーザー視点の属性を優先する** — `getByRole` / `getByLabel` / `getByPlaceholder` / `getByText` を使う。ネイティブ `<dialog>` は `getByRole('dialog')` で取得できる（閉じている dialog はアクセシビリティツリーに出ないため、開いているものだけにマッチする）
  - セマンティクスで特定できない場合のみ、コンポーネント側に `data-testid` を追加して `getByTestId` を使う
  - **CSS クラスや DOM 構造に依存するロケータを書かない** — `locator('div.rounded-lg')` のような Tailwind ユーティリティクラス依存や、`locator('..')` による親要素への遡上は、スタイルやマークアップの変更だけで壊れる
- **web-first assertion を使う** — `await expect(locator).toBeVisible()` のように自動待機・自動リトライされる形式で書く。`expect(await locator.isVisible()).toBe(true)` はリトライされないため使わない
- **固定待機を使わない** — `page.waitForTimeout()` で待たない。待機はロケータと `expect` の自動待機に任せる
- **Locator を使い、ElementHandle は使わない** — `page.$()` / `page.$$()` は使用しない
- **テストを独立させる** — 他のテストの実行順序や結果に依存しない。前提データは各テスト内で作成し、並列実行で衝突しないよう `uniqueName()` で一意にする
- **サードパーティに依存しない** — 外部サービス（Google OAuth・GitHub API 等）を実際に呼ばない。認証はセッション Cookie 注入で代替し、外部 API を叩く操作は `page.route()` でモックするか対象から外す
- **リトライで状態が壊れないようにする** — 共有データを変更するテストは、実行前に現在の状態を読み取ってから操作する（前回の試行が途中で失敗しても自己回復できるようにする）
- デバッグには UI モード（`pnpm test:e2e:ui`）と trace viewer を使う。CI 失敗時は Playwright レポートがアーティファクトとして保存される

上記のうち機械的に検査できるものは **`eslint-plugin-playwright`**（`apps/web/eslint.config.mjs` で `e2e/**/*.ts` に適用）が `pnpm lint` で強制する。web-first assertion の不使用・`waitForTimeout`・ElementHandle・`test.only` / `test.skip` の混入などはここで検出されるため、lint を通してから push すること。

## ドキュメント

- 開発者向けスペックの一覧は `docs/README.md` を参照する。今の仕様は `docs/specs/`、作業手順は `docs/guides/`、設計上の決定は `docs/adr/` に置く。追加・移動したら同ファイルの一覧も更新すること
- 複数の案を比べて選んだ、または後から変えにくい設計上の決定をしたら、同じ PR で `docs/adr/` に ADR を追加すること。書く基準・書き方・テンプレートは `docs/adr/README.md` を参照する
- 採用済みの ADR に反する変更をするときは、先にユーザーへ確認し、新しい ADR を書いて古いものの状態を更新すること。過去の ADR の本文は書き換えない
- 利用者向けドキュメントは `apps/web/content/docs/`（上記「ユーザー向けドキュメント」を参照）
