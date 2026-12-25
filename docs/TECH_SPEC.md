# 技術要件書：seiton

## 1. 技術スタック概要

| レイヤー | 技術 | 選定理由 |
| --- | --- | --- |
| フロントエンド/API | Next.js 16 (App Router) + TypeScript | フロントエンド・APIを一元管理。Server Actionsによる効率的なデータフェッチ |
| UI | Tailwind CSS + shadcn/ui | 高速なUI構築。カスタマイズ性が高くアクセシビリティ対応済み |
| Slack App | Slack Bolt for Node.js + TypeScript | Slackイベント・インタラクション処理に特化した公式フレームワーク |
| ORM | Drizzle ORM | 型安全・軽量。PostgreSQLとの親和性が高くマイグレーション管理が容易 |
| データベース | Cloud SQL for PostgreSQL 16 | 後述 |
| 認証 | Auth.js (NextAuth v5) | Next.jsとの統合が自然。Google/GitHub OAuthに対応 |
| バリデーション | Zod | フロント・バックエンドで型定義を共有可能 |
| ホスティング | Google Cloud Run | 後述 |
| 非同期処理 | Google Cloud Run Jobs | 後述 |
| イベントバス | Google Cloud Pub/Sub | サービス間の疎結合な非同期連携 |
| シークレット管理 | Google Cloud Secret Manager | 外部サービスのAPIキーを安全に保管 |
| CI/CD | GitHub Actions | コンテナビルド・Cloud Runへのデプロイ自動化 |
| パッケージ管理 | pnpm workspaces（モノレポ） | apps/web・apps/slack-appの共存管理 |

---

## 2. アーキテクチャ

```
                     ┌────────────────────────────────────────────────────┐
                     │                   Google Cloud                     │
                     │                                                    │
  ┌──────────┐  HTTP │  ┌──────────────────────────────────────────────┐ │
  │  Browser │ ────► │  │  Cloud Run: web (Next.js 16)                 │ │
  └──────────┘       │  │                                              │ │
                     │  │  ・Web UI (React)                            │ │
                     │  │  ・Internal API Routes                       │ │
                     │  └──────────────────────────┬───────────────────┘ │
                     │            ▲  Internal API   │                     │
                     │            │                 │                     │
  ┌──────────┐       │  ┌─────────┴────────────┐   │                     │
  │          │ ────► │  │  Cloud Run: slack-app │   │                     │
  │  Slack   │       │  │  (Bolt.js)            │   │                     │
  │          │ ◄──── │  │                       │   │                     │
  └──────────┘       │  │  ・Events 受信        │   │                     │
                     │  │  ・Interactions 受信  │   │                     │
                     │  │  ・DM / 通知 送信     │   │                     │
                     │  └─────────┬─────────────┘   │                     │
                     │            │ Pub/Sub          │                     │
                     │            ▼ Subscribe        │                     │
                     │  ┌──────────────────────────┐ │                     │
                     │  │  Cloud Pub/Sub           │ │                     │
                     │  └───────────┬──────────────┘ │                     │
                     │              │                 │                     │
                     │              ▼                 ▼                     │
                     │  ┌──────────────────────────────────────────────┐ │
                     │  │  Cloud Run Jobs                              │ │
                     │  │  ・scanner-job                              │ │
                     │  │  ・risk-assessment-job                      │ │
                     │  └──────────────────────────┬───────────────────┘ │
                     │                             │                      │
                     │                             ▼                      │
                     │  ┌──────────────────────────────────────────────┐ │
                     │  │  Cloud SQL (PostgreSQL 16)                   │ │
                     │  └──────────────────────────────────────────────┘ │
                     │                                                    │
                     └────────────────────────────────────────────────────┘
```

### サービス間の責務

| サービス | 責務 |
| --- | --- |
| **web (Next.js)** | Web UI の提供、データの読み書き用 Internal API の公開 |
| **slack-app (Bolt.js)** | Slack との双方向通信を一手に担う。受信したイベント・インタラクションは web の Internal API に委譲 |
| **Cloud Run Jobs** | スキャン・リスク判定などのバッチ処理。完了後は Pub/Sub にイベントを発行 |

---

## 3. Google Cloud 構成

### 3.1 Cloud Run: web（Next.js）

- Next.js 16 を Docker コンテナとして実行
- スケール: min-instances=1、max-instances=10（初期値）
- Slack に関する処理・依存は持たない
- サービスアカウントに Cloud SQL・Pub/Sub・Secret Manager へのアクセス権を付与

### 3.2 Cloud Run: slack-app（Bolt.js）

- Slack の Events API・Interactive Components の受信エンドポイントを提供
- 受信したイベント・インタラクションを処理し、web の Internal API を呼び出してデータ操作を委譲
- Slack への DM 送信・メッセージ投稿もこのサービスが一元的に担う
- Pub/Sub の `risk-flagged` トピックをサブスクライブし、リスク検知時に Slack 通知を送信
- web との通信は Cloud Run の内部 URL + Google-signed ID Token によるサービス間認証を使用
- HTTP モードで動作（Socket Mode は使用しない。Cloud Run でのスケールアウトに対応するため）

### 3.3 Cloud Run Jobs（非同期・バッチ処理）

| Job 名 | トリガー | 内容 |
| --- | --- | --- |
| `scanner-job` | Cloud Scheduler（定期）/ Pub/Sub（即時） | GitHub・AWS・Google Cloud を横断して NHI をスキャン |
| `risk-assessment-job` | `nhi-detected` Pub/Sub | 取得した NHI に対してリスク判定（過剰権限・長期未更新など）を実行 |
| `migration-job` | デプロイ時（CI/CD） | Drizzle によるDBマイグレーション実行 |

### 3.4 Cloud Pub/Sub

| トピック名 | 発行者 | 購読者 | 用途 |
| --- | --- | --- | --- |
| `nhi-detected` | scanner-job | risk-assessment-job | NHI 検知イベントの伝達 |
| `risk-flagged` | risk-assessment-job | slack-app | リスク検知時の Slack 通知トリガー |
| `enrichment-completed` | slack-app（Slack インタラクション受信後） | risk-assessment-job | ユーザーによる情報補完完了の通知 |
| `note-updated` | web（ノートのメタデータ・メンバー変更後） | risk-assessment-job | ノート変更に伴う実効値の変化を対象メンバーに即時再評価させる |

### 3.5 Cloud SQL for PostgreSQL

- エンジン: PostgreSQL 16
- 接続方式: Cloud SQL Auth Proxy（Unix ソケット経由）
- バックアップ: 日次自動バックアップ・ポイントインタイムリカバリ有効
- web・slack-app・Cloud Run Jobs いずれも同一インスタンスに接続

### 3.6 Cloud Secret Manager

| シークレット | 参照サービス |
| --- | --- |
| Slack Bot Token / Signing Secret | slack-app（Bot Token は web も参照する。DM の送信と、回答者の特定に使う） |
| AWS Access Key（スキャン用） | scanner-job |
| Database 接続文字列（`DATABASE_URL` / `CREDENTIALS_DB_URL`） | web・slack-app・Jobs |
| `AUTH_SECRET` / `AUTH_URL` | web |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | web |
| `CREDENTIAL_ENCRYPTION_KEY` | web・Jobs |
| `INTERNAL_API_SECRET` | web・slack-app |

Slack と連携する組織は、シークレットではない環境変数 `SLACK_ORGANIZATION_ID`（web。`organizations.id`）で指定する。Internal API が読み書きできるのはこの組織だけで、slack-app からは指定できない（`docs/spec-web.md` §3.8）。

---

## 4. データベース設計方針

Drizzle ORM を使用し PostgreSQL のスキーマを管理する。スキーマ定義は `packages/db` に集約し、web・slack-app・Jobs から共通利用する。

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
| `risks` | 検知されたリスク情報 |
| `inbox_items` | Inbox に表示する未対応タスク |
| `policies` | 組織のガバナンスルール |
| `audit_logs` | 操作・変更履歴 |

---

## 5. 認証・認可・マルチテナント

- **認証:** Auth.js (NextAuth v5) + Google OAuth / GitHub OAuth（web のみ）
  - セッションは Cookie の JWT。読むたびに DB のユーザーと照らし合わせ、無効化されたユーザー・サインインから 7 日を過ぎたセッションは破棄する（`docs/spec-web.md` §3「セッション」）
- **マルチテナント:** `organizations` テーブルによる論理分離。全クエリに `organization_id` を付与
- **サービス間認証:** slack-app → web の API 呼び出しには Google-signed ID Token を使用（Cloud Run サービス間認証）。**現状は未実装**で、共有シークレット（`INTERNAL_API_SECRET`）と web の前段の IAP で保護している（`docs/spec-web.md` §3.8）
- **認可:** Subject-Action-Resource パターンによる RBAC。`packages/shared/src/authorization.ts` に一元定義

### 認可モデル（RBAC）

ロールベースの認可を Subject-Action-Resource パターンで実装。

**ロール:**

| ロール | 概要 |
| --- | --- |
| `admin` | 組織の全リソースに対するフルアクセス |
| `member` | Inventory 関連操作のみ許可 |

**リソースとアクション:**

| リソース | アクション | admin | member |
| --- | --- | --- | --- |
| `integration` | `create`, `delete`, `trigger_scan` | ✅ | ❌ |
| `team` | `create`, `update`, `delete`, `manage_members` | ✅ | ❌ |
| `inventory` | `create`, `update`, `delete`, `manage_links`, `manage_admins` | ✅ | ✅ |
| `user` | `manage_roles`, `deactivate` | ✅ | ❌ |

**実装レイヤー:**

| レイヤー | ファイル | 役割 |
| --- | --- | --- |
| 共通定義 | `packages/shared/src/authorization.ts` | `hasPermission()`, `getPermissions()` |
| API 認可 | `apps/web/src/lib/api-authz.ts` | `requirePermission()` — 403 レスポンスを返す early return ヘルパー |
| Route Handler 共通処理 | `apps/web/src/lib/api-auth.ts` / `api-route.ts` | `withAuth(options, handler)` — 認証に加え、`permission` / `params` / `body` / `mapError` の宣言で権限チェック・Zod 検証・サービス層エラー変換をまとめて行う |
| クライアント | `apps/web/src/components/auth/permission-provider.tsx` | `PermissionProvider` + `usePermission()` フック |

---

## 6. 外部インテグレーション

| 対象 | 手段 | 担当サービス | 用途 |
| --- | --- | --- | --- |
| GitHub | GitHub App（環境変数ベース） | scanner-job / web | Secrets・Actions Secrets のスキャン |
| AWS | AWS SDK v3（IAM 読み取り専用ロール） | scanner-job | IAM ユーザー・アクセスキーのスキャン |
| Google Cloud | Google Cloud SDK（閲覧専用 SA） | scanner-job | Secret Manager・SA キーのスキャン |
| Slack | Slack Bolt for Node.js | slack-app | イベント受信・インタラクション処理・通知送信 |

---

## 7. CI/CD パイプライン

GitHub Actions により web・slack-app それぞれのコンテナをビルド・デプロイする。

```
push to main
  ├─► [web]       Build → Push to Artifact Registry → Deploy to Cloud Run
  ├─► [slack-app] Build → Push to Artifact Registry → Deploy to Cloud Run
  └─► [migration] Run migration-job
```

- 環境: `staging`（main ブランチ）、`production`（タグ `v*.*.*`）の2環境
- 変更検知: pnpm workspace の変更差分を検知し、変更のあったアプリのみビルド・デプロイ

### 任意ブランチの手動 staging デプロイ

上記の `push to main` トリガーとは別に、`sota1235/seiton-deployer` の `deploy-staging.yml`（`workflow_dispatch`）で**任意のブランチを staging 環境に手動デプロイ**できる。レビュー目的で PR ブランチの内容を素早く確認するための仕組みで、web / migration / scanner / slack-app を同じコミットから一括デプロイする（DBマイグレーションは `jobs/migration` を Cloud Run Job として実行）。

- デプロイは本リポジトリから分離している（本リポジトリは public のため、GCP への認証経路を置かない）。Workload Identity Federation は seiton-deployer の main ブランチのワークフローだけを許可し、seiton のコードを実行するビルドジョブ（Artifact Registry への push のみ）と Cloud Run を更新するデプロイジョブで SA を分けている

- staging は**単一の共有環境**であり、ブランチごとに隔離された環境は作らない。デプロイすると既存の内容を上書きする
- 単一環境を採用した理由: PRごとに環境を隔離すると、Google OAuth のリダイレクトURI事前登録制や Slack App の Webhook URL 固定制への対応、DB分離のコストが大きいため。staging URL が固定であれば OAuth/Slack の設定は一度きりで済む
- 実行順序は `migration → deploy(web) → ヘルスチェック` とし、新しいコードが古いスキーマに当たる時間を作らないようにする

---

## 8. リポジトリ構成（モノレポ）

```
seiton/
├── apps/
│   ├── web/                   # Next.js 16
│   │   ├── src/
│   │   │   ├── app/           # App Router
│   │   │   │   ├── (dashboard)/
│   │   │   │   │   ├── inbox/
│   │   │   │   │   ├── inventory/
│   │   │   │   │   ├── users/
│   │   │   │   │   ├── teams/
│   │   │   │   │   ├── policies/
│   │   │   │   │   └── integrations/
│   │   │   │   ├── api/       # Internal API Routes
│   │   │   │   └── auth/
│   │   │   ├── components/
│   │   │   │   └── auth/      # PermissionProvider 等
│   │   │   └── lib/
│   │   └── Dockerfile
│   │
│   └── slack-app/             # Slack Bolt for Node.js
│       ├── src/
│       │   ├── handlers/      # イベント・インタラクションハンドラ
│       │   │   ├── events/
│       │   │   └── actions/
│       │   ├── pubsub/        # Pub/Sub サブスクライバ
│       │   └── client/        # web Internal API クライアント
│       └── Dockerfile
│
├── packages/
│   ├── db/                    # Drizzle スキーマ・クエリ（共通）
│   │   ├── schema/
│   │   ├── queries/
│   │   └── drizzle.config.ts
│   └── shared/                # 共通型定義・ユーティリティ・認可ロジック
│
├── jobs/                      # Cloud Run Jobs
│   ├── scanner/
│   ├── risk-assessment/
│   └── migration/
│
├── .github/workflows/
├── pnpm-workspace.yaml
└── package.json
```

---

## 9. 非機能要件

| 項目 | 方針 |
| --- | --- |
| セキュリティ | Secret Manager によるシークレット管理。NHI 本体の値は保存しない（ハッシュのみ）。サービス間通信は Google-signed ID Token で認証。web はすべてのレスポンスに CSP・HSTS 等のヘッダーを付ける（`docs/spec-web.md` §4） |
| 可観測性 | Cloud Logging + Cloud Trace。web・slack-app に OpenTelemetry を組み込む |
| スケーラビリティ | Cloud Run のオートスケールで対応。スキャン処理は Cloud Run Jobs で水平分散 |
| コスト | Cloud Run・Cloud SQL ともに小規模スタートし、使用量に応じてスケールアップ |

---

## 10. 今後の検討事項

- **Webhook の信頼性担保:** Pub/Sub サブスクリプションに dead-letter キューを設定
- **レート制限:** GitHub API・AWS API のレート制限を考慮したスキャンのスロットリング実装
- **キャッシュ:** インベントリ一覧など重いクエリに対して Redis（Memorystore）導入を検討
