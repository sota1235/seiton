# 技術要件書：seiton

## 1. 技術スタック概要

| レイヤー | 技術 | 選定理由 |
| --- | --- | --- |
| フロントエンド/API | Next.js 16 (App Router) + TypeScript | フロントエンド・APIを一元管理。Server Actionsによる効率的なデータフェッチ |
| UI | Tailwind CSS + 自前の共通部品 | 必要な部品が少なく、依存を増やさずに見た目をそろえられる（[ADR 019](adr/019-design-system-in-code.md)） |
| Slack App | Slack Bolt for Node.js + TypeScript | Slackイベント・インタラクション処理に特化した公式フレームワーク |
| ORM | Drizzle ORM | 型安全・軽量。PostgreSQLとの親和性が高くマイグレーション管理が容易 |
| データベース | Cloud SQL for PostgreSQL 16 | 後述 |
| 認証 | Auth.js (NextAuth v5) | Next.jsとの統合が自然。Google OAuthを使用 |
| バリデーション | Zod | フロント・バックエンドで型定義を共有可能 |
| ホスティング | Google Cloud Run | 後述 |
| 非同期処理 | pg-boss（PostgreSQL） | スキャンのキュー。既存の DB だけで動く（[ADR 005](adr/005-postgres-scan-queue.md)） |
| 定期実行 | Google Cloud Scheduler | scanner を HTTP で呼び出す（[ADR 009](adr/009-on-demand-scan-drain.md)） |
| シークレット管理 | Google Cloud Secret Manager | 外部サービスのAPIキーを安全に保管 |
| CI/CD | GitHub Actions | 検査・コンテナビルド・Cloud Runへのデプロイ |
| パッケージ管理 | pnpm workspaces（モノレポ） | web・slack-app・CLI・ジョブの共存管理 |

---

## 2. アーキテクチャ

```
┌──────────┐  HTTP   ┌───────────────────────┐        ┌────────────────────────┐
│ Browser  │ ──────► │ web (Next.js)         │ ─────► │ Cloud SQL (PostgreSQL) │
│ CLI      │         │  ・Web UI             │        │  ・アプリ DB           │
└──────────┘         │  ・API                │        │    （pg-boss を含む）  │
                     └───────────▲───────────┘        │  ・credentials DB      │
                                 │ Internal API       └────────────▲───────────┘
┌──────────┐         ┌───────────┴───────────┐                     │
│ Slack    │ ◄─────► │ slack-app (Bolt)      │                     │
└──────────┘         └───────────────────────┘                     │
┌──────────┐  HTTP   ┌───────────────────────┐                     │
│ Cloud    │ ──────► │ scanner               │ ────────────────────┤
│ Scheduler│         │  キューを空まで処理    │ ──► 外部サービス    │
└──────────┘         └───────────────────────┘                     │
                     ┌───────────────────────┐                     │
     デプロイ時 ───► │ migration (Job)       │ ────────────────────┘
                     └───────────────────────┘
```

### サービス間の責務

| サービス | 責務 |
| --- | --- |
| **web (Next.js)** | Web UI の提供、データの読み書き用 Internal API の公開 |
| **slack-app (Bolt.js)** | Slack との双方向通信を一手に担う。受信したイベント・インタラクションは web の Internal API に委譲 |
| **scanner** | 外部サービスのスキャン。呼び出されたときだけキューを処理する |
| **migration** | デプロイ時の DB マイグレーションとシード |

---

## 3. Google Cloud 構成

ここでは staging の構成を書く。本番環境はまだない。

### 3.1 Cloud Run: web（Next.js）

- Next.js 16 を Docker コンテナとして実行
- スケール: min-instances=0、max-instances=1
- 「スキャン実行」ではジョブをキューに入れるだけで、web の中ではスキャンしない

### 3.2 Cloud Run: slack-app（Bolt.js）

- Slack の Events API・Interactive Components の受信エンドポイントを提供
- 受信した操作を処理し、web の Internal API を呼び出してデータ操作を委譲
- HTTP モードで動作（Socket Mode は使用しない。Cloud Run でのスケールアウトに対応するため）
- スケール: min-instances=0、max-instances=1

### 3.3 Cloud Run: scanner / migration

| サービス | 種類 | 起動 | 内容 |
| --- | --- | --- | --- |
| scanner | Service（min=0） | Cloud Scheduler（2 分ごとの `/drain`、毎日 2:00 JST の `/enqueue/daily`） | キューのスキャンを処理する |
| migration | Job | デプロイ時 | DB マイグレーションとシード |

詳細は `docs/specs/spec-jobs.md` と `docs/specs/spec-scan-async-execution.md` を参照。

### 3.4 サービス間のイベント

Pub/Sub などのイベントバスは使っていない。非同期の処理が必要になったら、スキャンと同じ pg-boss のキューを使う（[ADR 005](adr/005-postgres-scan-queue.md)）。

### 3.5 Cloud SQL for PostgreSQL

- エンジン: PostgreSQL 16
- 接続方式: Cloud SQL Auth Proxy（Unix ソケット経由）
- バックアップ: 日次自動バックアップ・ポイントインタイムリカバリ有効
- web・scanner・migration が同じインスタンスに接続する。slack-app は DB に接続せず、web の Internal API を通す
- アプリ DB と、認証情報を暗号化して置く credentials DB の 2 つに分ける

### 3.6 Cloud Secret Manager

| シークレット | 参照サービス |
| --- | --- |
| Slack Bot Token / Signing Secret | slack-app |
| Database 接続文字列（`DATABASE_URL` / `CREDENTIALS_DB_URL`） | web・scanner・migration |
| `AUTH_SECRET` / `AUTH_URL` | web |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | web |
| `CREDENTIAL_ENCRYPTION_KEY` | web・scanner |
| `INTERNAL_API_SECRET` | web・slack-app |

接続先サービスの認証情報（GitHub App の秘密鍵など）は Secret Manager ではなく、credentials DB に暗号化して保存する。

---

## 4. データベース設計方針

Drizzle ORM を使用し PostgreSQL のスキーマを管理する。スキーマ定義は `packages/db` に集約し、web と各ジョブから共通利用する。全テーブルは `docs/specs/spec-database.md` を参照。

### 主要テーブル（概要）

| テーブル | 概要 |
| --- | --- |
| `organizations` | テナント（組織）情報 |
| `users` | ユーザー情報（Auth.js 連携） |
| `integrations` | 外部サービスとの接続設定（GitHub・AWS・Google Cloud 等） |
| `identity_locations` | NHI の所在（Secret が存在する場所） |
| `identity_credentials` | NHI の実態（何のキーか、権限など） |
| `nhi_links` | Location と Credential の紐付け |
| `notes` | 複数の Credential を束ねる意味付けの単位 |
| `note_credentials` / `note_admins` / `note_templates` | ノートのメンバー・管理者・メモテンプレート |
| `audit_logs` | 操作・変更履歴 |

---

## 5. 認証・認可・マルチテナント

- **認証:** Auth.js (NextAuth v5) + Google OAuth（web のみ）。CLI などは API トークンを使う（`docs/specs/spec-cli.md` §5）
- **マルチテナント:** `organizations` テーブルによる論理分離。全クエリに `organization_id` を付与
- **サービス間認証:** slack-app → web の Internal API は共有シークレット（`INTERNAL_API_SECRET`）で認証する。Google-signed ID Token への置き換えは未実装
- **認可:** Subject-Action-Resource パターンによる RBAC。`packages/shared/src/authorization.ts` に一元定義

- **前段の認証プロキシ:** IAP などが web の前にある構成にも、ない構成にも対応する。プロキシの存在を認証の前提にしない（[ADR 011](adr/011-iap-independent-cli.md)）

### 認可モデル（RBAC）

ロールベースの認可を Subject-Action-Resource パターンで実装。

**ロール:**

| ロール | 概要 |
| --- | --- |
| `admin` | 組織の全リソースに対するフルアクセス |
| `member` | インベントリと、自分が管理するノートの操作 |

**リソースとアクション:**

| リソース | アクション | admin | member |
| --- | --- | --- | --- |
| `integration` | `create`, `update`, `delete`, `trigger_scan`, `view_scan_logs`, `view_history` | ✅ | ❌ |
| `team` | `create`, `update`, `delete`, `manage_members` | ✅ | ❌ |
| `inventory` | `create`, `update`, `delete`, `manage_links`, `manage_admins` | ✅ | ✅ |
| `user` | `manage_roles` | ✅ | ❌ |
| `settings` | `create`, `update`, `delete` | ✅ | ❌ |
| `note` | `create`, `update`, `manage_members`, `manage_admins` | ✅ | ✅（変更は管理するノートだけ） |
| `note` | `delete`, `manage_templates` | ✅ | ❌ |

**実装レイヤー:**

| レイヤー | ファイル | 役割 |
| --- | --- | --- |
| 共通定義 | `packages/shared/src/authorization.ts` | `hasPermission()`, `getPermissions()` |
| API 認可 | `apps/web/src/lib/api-authz.ts` | `requirePermission()` — 403 レスポンスを返す early return ヘルパー |
| Route Handler 共通処理 | `apps/web/src/lib/api-auth.ts` / `api-route.ts` | `withAuth(options, handler)` — 認証に加え、`permission` / `params` / `body` / `mapError` の宣言で権限チェック・Zod 検証・サービス層エラー変換をまとめて行う |
| クライアント | `apps/web/src/components/auth/permission-provider.tsx` | `PermissionProvider` + `usePermission()` フック |

---

## 6. 外部インテグレーション

| 対象 | 手段 | 用途 |
| --- | --- | --- |
| GitHub | GitHub App | Actions の Secret、Deploy Key のスキャン。チームの取り込み |
| Google Cloud | サービスアカウントの権限借用、またはキー | Secret Manager、サービスアカウントキー、API キーのスキャン |
| AWS | AWS SDK v3（AssumeRole、読み取り専用） | IAM アクセスキー、Secrets Manager のスキャン |
| Cloudflare | API トークン | Workers Secrets、Account API Token のスキャン |
| 1Password | Service Account | 承認したアイテムの同期 |
| Anthropic | Admin API | API キーのスキャンと状態の同期 |
| OpenAI | Admin API | プロジェクトの API キー、Admin API Key のスキャンと状態の同期 |
| Devin | API v3（service user の API キー） | Secrets のスキャン。Enterprise では service user の API キーのスキャンと状態の同期も |
| Slack | Slack Bolt for Node.js | インタラクションの処理 |

取得する項目は `docs/specs/spec-jobs.md` §2.3 を参照。

--- | --- | --- | --- |
| GitHub | GitHub App（環境変数ベース） | scanner-job / web | Secrets・Actions Secrets のスキャン |
| AWS | AWS SDK v3（IAM 読み取り専用ロール） | scanner-job | IAM ユーザー・アクセスキーのスキャン |
| Google Cloud | Google Cloud SDK（閲覧専用 SA） | scanner-job | Secret Manager・SA キーのスキャン |
| Slack | Slack Bolt for Node.js | slack-app | イベント受信・インタラクション処理・通知送信 |

---

## 7. CI/CD パイプライン

GitHub Actions で動かす。staging への自動デプロイと本番環境はまだない。

| ワークフロー | 契機 | 内容 |
| --- | --- | --- |
| `ci.yml` | PR・`main` への push | lint / 型チェック / 単体テスト / E2E（デモモードを含む） |
| `lint-workflows.yml` | ワークフローの変更 | ワークフローの検査 |
| `publish-images.yml` | `main` への push・`v*` タグ | web / migration / scanner / slack-app と、公開デモのイメージを GHCR に公開 |
| `labeler.yml` | PR | CLI に関わる PR に `cli` ラベルを付ける |
| `tagpr-cli.yml` | CLI に関わる変更の `main` への push | CLI のリリース PR と `apps/cli/v*` タグを作る（[ADR 039](adr/039-release-tags-per-product.md)） |
| `publish-cli.yml` | `apps/cli/v*` タグ | CLI を npm に仮置き（`docs/guides/release-cli.md`） |

### 任意ブランチの手動 staging デプロイ

`sota1235/seiton-deployer` の `deploy-staging.yml`（`workflow_dispatch`）で**任意のブランチを staging 環境に手動デプロイ**できる。レビュー目的で PR ブランチの内容を素早く確認するための仕組みで、web / migration / scanner / slack-app を同じコミットから一括デプロイする（DBマイグレーションは `jobs/migration` を Cloud Run Job として実行）。

- デプロイは本リポジトリから分離している（本リポジトリは public のため、GCP への認証経路を置かない）。Workload Identity Federation は seiton-deployer の main ブランチのワークフローだけを許可し、seiton のコードを実行するビルドジョブ（Artifact Registry への push のみ）と Cloud Run を更新するデプロイジョブで SA を分けている

- staging は**単一の共有環境**であり、ブランチごとに隔離された環境は作らない。デプロイすると既存の内容を上書きする
- 単一環境を採用した理由: PRごとに環境を隔離すると、Google OAuth のリダイレクトURI事前登録制や Slack App の Webhook URL 固定制への対応、DB分離のコストが大きいため。staging URL が固定であれば OAuth/Slack の設定は一度きりで済む
- 実行順序は `migration → deploy → ヘルスチェック` とし、新しいコードが古いスキーマに当たる時間を作らないようにする

---

## 8. リポジトリ構成（モノレポ）

```
seiton/
├── apps/
│   ├── web/             # Next.js 16（Web UI・API・利用者向けドキュメント）
│   ├── slack-app/       # Slack Bolt for Node.js
│   └── cli/             # seiton CLI
├── packages/
│   ├── db/              # Drizzle スキーマ・マイグレーション・サービス層
│   ├── credentials-db/  # 認証情報を暗号化して置く DB
│   ├── queue/           # スキャンのキュー（pg-boss）
│   └── shared/          # 共通の型・ユーティリティ・認可の定義
├── jobs/
│   ├── scanner/         # スキャン（Cloud Run Service）
│   └── migration/       # マイグレーションとシード（Cloud Run Job）
└── docs/                # 開発者向けドキュメント
```

---

## 9. 非機能要件

| 項目 | 方針 |
| --- | --- |
| セキュリティ | Secret Manager によるシークレット管理。NHI 本体の値は保存しない（末尾の数文字などのヒントだけを持つ）。web はすべてのレスポンスに CSP・HSTS などのセキュリティヘッダーを付ける（[spec-web.md §4](specs/spec-web.md)）。web のセッションは、ログインから 7 日で失効する |
| 可観測性 | Cloud Logging。トレースは未導入 |
| スケーラビリティ | Cloud Run のオートスケールで対応。スキャンは web から切り離し、キューで処理する |
| コスト | Cloud Run・Cloud SQL ともに小規模スタートし、使用量に応じてスケールアップ |

---

## 10. 今後の検討事項

- **トレース:** web・slack-app・scanner への OpenTelemetry の導入
- **キャッシュ:** インベントリ一覧など重いクエリに対する Redis（Memorystore）の導入
