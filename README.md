# seiton

Non-Human Identity (NHI) ライフサイクル管理プラットフォーム。

APIキーやサービスアカウントなどの NHI を半自動で棚卸し・リスク評価し、ライフサイクル全体（発行・棚卸し・リスク是正・削除）を統制します。

## アーキテクチャ

pnpm workspaces によるモノレポ構成：

```
seiton/
├── apps/
│   ├── web/             # Next.js 16 (App Router) - Web UI + Internal API
│   └── slack-app/       # Slack Bolt (HTTP モード) - Slack 双方向通信
├── packages/
│   ├── db/              # Drizzle ORM スキーマ・マイグレーション
│   └── shared/          # 共通型定義・ユーティリティ
└── jobs/
    ├── scanner/          # GitHub/AWS/Google Cloud スキャン (Cloud Run Jobs)
    ├── risk-assessment/  # リスク判定バッチ
    └── migration/        # DB マイグレーション実行
```

## 技術スタック

| カテゴリ | 技術 |
|---|---|
| フレームワーク | Next.js 16 (App Router) |
| 言語 | TypeScript |
| UI | Tailwind CSS + shadcn/ui |
| ORM | Drizzle ORM |
| DB | PostgreSQL 16 |
| 認証 | Auth.js (NextAuth v5) + Google OAuth |
| バリデーション | Zod |
| Slack | Slack Bolt for Node.js (HTTP モード) |
| パッケージマネージャ | pnpm workspaces |

## セットアップ

### 前提条件

- Node.js
- pnpm
- Docker

### 手順

```bash
# 依存パッケージのインストール
pnpm install

# ローカル DB 起動
docker compose up -d

# DB マイグレーション
pnpm db:migrate

# DB シード（ベースラインポリシー登録）
pnpm db:seed
```

## 開発コマンド

```bash
# 全サービス開発サーバー起動
pnpm dev

# ビルド
pnpm build

# Lint
pnpm lint

# DB スキーマからマイグレーションファイル生成
pnpm db:generate

# DB マイグレーション実行
pnpm db:migrate
```

## ドキュメント

| ファイル | 内容 |
|---|---|
| [docs/SPEC.md](docs/SPEC.md) | プロダクト概要・データモデル・主要機能 |
| [docs/TECH_SPEC.md](docs/TECH_SPEC.md) | 技術スタック・アーキテクチャ・リポジトリ構成 |
| [docs/spec-database.md](docs/spec-database.md) | DB スキーマ詳細 |
| [docs/spec-web.md](docs/spec-web.md) | Web アプリ仕様 |
| [docs/spec-slack-app.md](docs/spec-slack-app.md) | Slack App 仕様 |
| [docs/spec-jobs.md](docs/spec-jobs.md) | Cloud Run Jobs 仕様 |
| [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md) | フェーズ別実装計画・進捗管理 |
