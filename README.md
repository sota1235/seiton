# seiton

Non-Human Identity (NHI) ライフサイクル管理プラットフォーム。

APIキーやサービスアカウントなどの NHI を半自動で棚卸し・リスク評価し、ライフサイクル全体（発行・棚卸し・リスク是正・削除）を統制します。

GitHub / Google Cloud / AWS / Cloudflare / 1Password / Anthropic (Claude) を横断スキャンして NHI を発見し、Credential / Location として一元管理します。

## アーキテクチャ

pnpm workspaces によるモノレポ構成：

```
seiton/
├── apps/
│   ├── web/              # Next.js 16 (App Router) - Web UI + Internal API + ユーザー向けドキュメント (/docs)
│   └── slack-app/        # Slack Bolt (HTTP モード) - Slack 双方向通信
├── packages/
│   ├── db/               # Drizzle ORM スキーマ・マイグレーション・サービス層（全サービス共通）
│   ├── credentials-db/   # インテグレーション認証情報を暗号化保存する分離 DB
│   ├── queue/            # スキャンキュー（pg-boss / PostgreSQL）
│   └── shared/           # 共通型定義・ユーティリティ
└── jobs/
    ├── scanner/          # 外部サービスのスキャン worker（Cloud Run Service・呼び出し駆動でキューをドレイン）
    └── migration/        # DB マイグレーション実行（Cloud Run Job）
```

| サービス | 役割 |
|---|---|
| `web` | Web UI と Internal API を提供する。ユーザー向けドキュメント（`apps/web/content/docs/`）も `/docs` で配信する |
| `slack-app` | Slack との双方向通信。受信イベントを web の Internal API に委譲する |
| `scanner` | 外部サービスをスキャンし `identity_credentials` / `identity_locations` に保存する。PostgreSQL キュー（pg-boss）を Cloud Scheduler からの呼び出しでドレインする（常駐ポーリングはしない） |
| `migration` | デプロイ時に DB マイグレーションとシードを実行する |

リスク評価ジョブと Pub/Sub 連携は未実装です。詳細は [docs/TECH_SPEC.md](docs/TECH_SPEC.md) と [docs/spec-scan-async-execution.md](docs/spec-scan-async-execution.md) を参照してください。

## 技術スタック

| カテゴリ | 技術 |
|---|---|
| フレームワーク | Next.js 16 (App Router) |
| 言語 | TypeScript |
| UI | Tailwind CSS + shadcn/ui |
| ORM | Drizzle ORM |
| DB | PostgreSQL 16（アプリ DB と credentials DB の 2 つ） |
| キュー | pg-boss（PostgreSQL） |
| 認証 | Auth.js (NextAuth v5) + Google OAuth |
| バリデーション | Zod |
| Slack | Slack Bolt for Node.js (HTTP モード) |
| テスト | Vitest（単体）・Playwright（E2E）・Storybook |
| Lint | oxlint / ESLint・textlint + prh（ドキュメントの表記揺れ） |
| パッケージマネージャ | pnpm workspaces |
| インフラ | Google Cloud（Cloud Run・Cloud SQL・Cloud Scheduler） |

## セットアップ

### 前提条件

- Node.js 24
- pnpm 10
- Docker

### 手順

```bash
# 依存パッケージのインストール
pnpm install

# 環境変数の設定（値は .env.example のコメントを参照）
cp .env.example .env

# ローカル DB 起動（seiton_dev と seiton_credentials の 2 つの DB が作成される）
docker compose up -d

# アプリ DB のマイグレーション
pnpm db:migrate

# credentials DB のマイグレーション
pnpm credentials-db:migrate

# DB シード（サービスプリセット登録）
pnpm db:seed
```

## 開発コマンド

```bash
# 全サービス開発サーバー起動
pnpm dev

# ビルド
pnpm build

# Lint / 型チェック / 単体テスト（push 前に必ず実行する）
pnpm lint
pnpm typecheck
pnpm test

# E2E テスト（apps/web。ローカル DB が必要）
pnpm test:e2e

# scanner の結合テスト
pnpm test:integration

# ユーザー向けドキュメントの表記揺れチェック
pnpm lint:docs
pnpm lint:docs:fix

# Storybook
pnpm storybook
pnpm storybook:build

# ER 図の再生成（packages/db/src/schema/ を変更したとき）
pnpm db:erd
```

> **Note:** マイグレーションは `packages/db/drizzle/` に SQL を手書きし、`meta/_journal.json` にエントリを追記します。`pnpm db:generate` は使用できません（詳細は [CLAUDE.md](CLAUDE.md) の「DB 処理の指針」を参照）。

## ステージング環境へのデプロイ

任意のブランチを共有 staging 環境（Cloud Run）にデプロイできます。GitHub Actions の `Deploy to Staging` ワークフロー（[.github/workflows/deploy-staging.yml](.github/workflows/deploy-staging.yml)）を `workflow_dispatch` で起動してください。

```bash
gh workflow run deploy-staging.yml -f branch=<デプロイするブランチ名>
```

staging は共有環境が 1 つのみです。他の人のデプロイを上書きするため、実行前に確認してください。

## ドキュメント

開発者向けスペックは `docs/` に、利用者向けのセットアップ手順・機能ガイドは `apps/web/content/docs/` に置いています。開発時の規約（テスト方針・DB 処理の指針・ドキュメント更新ルール等）は [CLAUDE.md](CLAUDE.md) にまとめています。

| ファイル | 内容 |
|---|---|
| [docs/SPEC.md](docs/SPEC.md) | プロダクト概要・データモデル・主要機能 |
| [docs/TECH_SPEC.md](docs/TECH_SPEC.md) | 技術スタック・アーキテクチャ・リポジトリ構成 |
| [docs/spec-database.md](docs/spec-database.md) | DB スキーマ詳細（ER 図: [docs/erd.svg](docs/erd.svg)） |
| [docs/spec-web.md](docs/spec-web.md) | Web アプリ仕様（画面・API） |
| [docs/spec-slack-app.md](docs/spec-slack-app.md) | Slack App 仕様 |
| [docs/spec-jobs.md](docs/spec-jobs.md) | Cloud Run Jobs 仕様 |
| [docs/spec-scan-async-execution.md](docs/spec-scan-async-execution.md) | スキャン非同期実行・定期実行アーキテクチャ |
| [docs/spec-scan-logs.md](docs/spec-scan-logs.md) | スキャン実行ログの閲覧機能 |
| [docs/spec-inventory-lifecycle.md](docs/spec-inventory-lifecycle.md) | Credential / Location のライフサイクル・ステータス管理 |
| [docs/spec-note.md](docs/spec-note.md) | ノート（Note）による Credential / Location の束ね管理 |
| [docs/spec-unified-service.md](docs/spec-unified-service.md) | サービス定義の Credential / Location 統合 |
| [docs/spec-location-service-type.md](docs/spec-location-service-type.md) | Location のサービス / タイプ・Manual インテグレーション廃止 |
| [docs/spec-integration-credential-self-management.md](docs/spec-integration-credential-self-management.md) | インテグレーション認証情報のセルフインベントリ |
| [docs/spec-integration-1password.md](docs/spec-integration-1password.md) | 1Password インテグレーション（選択的アイテム同期） |
| [docs/spec-gcp-keyless.md](docs/spec-gcp-keyless.md) | Google Cloud 連携のキーレス化検討 |
| [docs/spec-user-docs.md](docs/spec-user-docs.md) | ユーザー向けドキュメントのホスティング方針 |
| [docs/STORYBOOK.md](docs/STORYBOOK.md) | Storybook ガイド |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | フェーズ別実装計画・進捗管理 |
