# seiton

Non-Human Identity (NHI) ライフサイクル管理プラットフォーム。

APIキーやサービスアカウントなどの NHI を半自動で棚卸しし、ライフサイクル全体（発行・棚卸し・是正・削除）を統制します。

GitHub / Google Cloud / AWS / Cloudflare / 1Password / Anthropic (Claude) / OpenAI / Devin を横断スキャンして NHI を発見し、Credential / Location として一元管理します。

## アーキテクチャ

pnpm workspaces によるモノレポ構成：

```
seiton/
├── apps/
│   ├── web/              # Next.js 16 (App Router) - Web UI + Internal API + ユーザー向けドキュメント (/docs)
│   ├── slack-app/        # Slack Bolt (HTTP モード) - Slack 双方向通信
│   └── cli/              # seiton CLI - 端末やスクリプトから seiton を参照する（apps/cli/README.md）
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

構成の詳細は [docs/TECH_SPEC.md](docs/TECH_SPEC.md) と [docs/specs/spec-scan-async-execution.md](docs/specs/spec-scan-async-execution.md) を参照してください。

## 技術スタック

| カテゴリ | 技術 |
|---|---|
| フレームワーク | Next.js 16 (App Router) |
| 言語 | TypeScript |
| UI | Tailwind CSS + 自前の共通部品（[ガイド](docs/guides/design-system.md)） |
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

## セルフホスティング

自分の Google Cloud（Cloud Run・Cloud SQL）にデプロイする手順は [docs/guides/self-hosting.md](docs/guides/self-hosting.md) にあります。公開しているイメージを使うため、ビルドは要りません。

## 開発環境のセットアップ

### 前提条件

- Node.js 24
- pnpm 12（バージョンは `mise.toml` / `package.json` の `packageManager` で固定。[mise](https://mise.jdx.dev/) を使う場合は `mise install` で揃う）
- Docker

### 手順

```bash
# 依存パッケージのインストール
pnpm install

# 環境変数の設定（値は .env.example のコメントを参照）
cp .env.example .env

# .env の SEITON_ORG_CREATORS に自分のメールアドレスを書く（書かないと、最初の組織を作れずログインできない）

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

任意のブランチを共有 staging 環境（Cloud Run）にデプロイできます。デプロイは別リポジトリ `sota1235/seiton-deployer`（private）の `Deploy to Staging` ワークフローで行います。

```bash
gh workflow run deploy-staging.yml -R sota1235/seiton-deployer -f branch=<デプロイするブランチ名>
```

staging は共有環境が 1 つのみです。他の人のデプロイを上書きするため、実行前に確認してください。

## ドキュメント

- **開発者向けスペック**: [docs/README.md](docs/README.md) に一覧がある
- **利用者向けガイド**: `apps/web/content/docs/` に置き、web アプリの `/docs` で配信する
- **開発規約**（テスト方針・DB 処理の指針・ドキュメント更新ルール等）: [CLAUDE.md](CLAUDE.md)

## ライセンス

[MIT](LICENSE)
