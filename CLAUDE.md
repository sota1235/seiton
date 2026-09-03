# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## プロジェクト概要

**seiton** は Non-Human Identity (NHI)（APIキー・サービスアカウント等）のライフサイクルを管理するプラットフォーム。GitHub / AWS / Google Cloud をスキャンし、発見した NHI を半自動で棚卸し・リスク評価する。

## 現在の状況

- **Phase 0 未着手**（ドキュメント整備完了）
- 実装計画は `docs/IMPLEMENTATION_PLAN.md` で管理。フェーズ完了時に「現在地・引き継ぎメモ」セクションを更新すること。

## アーキテクチャ

pnpm workspaces モノレポ構成：

```
seiton/
├── apps/
│   ├── web/          # Next.js 16 (App Router) + Tailwind CSS + shadcn/ui
│   ├── slack-app/    # Slack Bolt for Node.js (HTTP モード)
│   └── extension/    # Chrome 拡張 (WXT / MV3)。SaaS 管理画面からの半自動同期
├── packages/
│   ├── db/           # Drizzle ORM スキーマ・クエリ（全サービス共通）
│   └── shared/       # 共通型定義・ユーティリティ
└── jobs/
    ├── scanner/       # GitHub/AWS/Google Cloud スキャン（呼び出し駆動ドレイン。Cloud Run Service・min=0）
    ├── risk-assessment/ # リスク判定バッチ
    └── migration/     # DB マイグレーション実行
```

### サービス間の責務

| サービス | 役割 |
|---|---|
| `web` | Web UI + Internal API の提供 |
| `slack-app` | Slack との双方向通信。受信イベントを web の Internal API に委譲 |
| `extension` | API スキャン不可の SaaS（Notion 等）の管理画面から credential を半自動同期。web の `/api/extension/*` を利用 |
| `scanner-job` | 外部サービス（GitHub/AWS/Google Cloud）を横断スキャンし `identity_locations` に保存。PostgreSQL キュー（pg-boss）を**呼び出し駆動でドレイン**する（常駐ポーリングはしない）。Cloud Scheduler が `POST /drain`（2 分毎）と `POST /enqueue/daily`（毎日 2:00 JST）を叩いて駆動し、待機中は min=0 に縮小する（`docs/spec-scan-async-execution.md` §7） |
| `risk-assessment-job` | ポリシー評価エンジン。リスクを `risks` / `inbox_items` に書き込む |

### Pub/Sub トピック

| トピック | 発行者 → 購読者 |
|---|---|
| `nhi-detected` | scanner-job → risk-assessment-job |
| `risk-flagged` | risk-assessment-job → slack-app |
| `enrichment-completed` | slack-app → risk-assessment-job |
| `note-updated` | web → risk-assessment-job |

※ 上記トピックはいずれも未実装。スキャンの非同期実行は Pub/Sub ではなく **PostgreSQL キュー（pg-boss）** で実装済み（`docs/spec-scan-async-execution.md`）。定期実行と、キューのドレイン起動のみ **Cloud Scheduler** が担う（min=0 の Cloud Run では常駐ポーリング・プロセス内 cron が維持できないため）。risk-assessment 連携を実装する際もキューは同方式に揃えることを推奨する。

## 技術スタック

- **フレームワーク**: Next.js 16 (App Router)
- **言語**: TypeScript
- **UI**: Tailwind CSS + shadcn/ui
- **ORM**: Drizzle ORM（スキーマ定義は `packages/db/schema/`）
- **DB**: PostgreSQL 16（ローカルは Docker）
- **認証**: Auth.js (NextAuth v5) + Google OAuth / GitHub OAuth
- **バリデーション**: Zod
- **Slack**: Slack Bolt for Node.js（Socket Mode 不使用・HTTP モード）
- **パッケージマネージャ**: pnpm workspaces

## 開発コマンド（Phase 0 セットアップ後）

```bash
# ローカル DB 起動
docker compose up -d

# DB マイグレーション
pnpm db:migrate

# DB シード（ベースラインポリシー登録）
pnpm db:seed

# 全サービス開発サーバー起動
pnpm dev

# ビルド
pnpm build

# Lint
pnpm lint

# Storybook 開発サーバー起動
pnpm storybook

# Storybook 静的ビルド
pnpm storybook:build
```

## ステージング環境へのデプロイ

任意のブランチを共有 staging 環境（Cloud Run）にデプロイできる。GitHub Actions の `Deploy to Staging` ワークフロー（`.github/workflows/deploy-staging.yml`）を `workflow_dispatch` で起動する。

```bash
# gh CLI から起動する場合
gh workflow run deploy-staging.yml \
  -f branch=<デプロイするブランチ名> \
  -f skip_migration=false

# 実行状況の確認
gh run list --workflow=deploy-staging.yml
```

GitHub の Web UI からは Actions タブ → `Deploy to Staging` → `Run workflow` でブランチ名を入力して実行する。

**ワークフローの入力**

| 入力 | 必須 | 説明 |
|---|---|---|
| `branch` | ✅ | デプロイするブランチ名 |
| `skip_migration` | - | DB マイグレーションをスキップする。**シード（プリセット投入）もスキップされる**ため、プリセット追加を含むブランチでは false にすること（デフォルト: false） |

**デプロイの流れ**（詳細は `deploy-staging.yml` を参照）

1. web / migration の Docker イメージをビルドし Artifact Registry に push
2. migration job（`seiton-migration-staging`）をデプロイ・実行（スキーマを先に更新してから新コードを出す。マイグレーション後にシード＝サービスプリセット等も冪等に投入される）
3. web service（`seiton-web-staging`、リージョン: asia-northeast1）をデプロイ
4. `/api/health` でヘルスチェック

**注意事項**

- staging は共有環境が 1 つのみ。`concurrency` で同時デプロイは直列化されるが、他の人のデプロイを上書きするため実行前に確認すること
- 破壊的な DB マイグレーションを含むブランチをデプロイすると、他ブランチの動作確認に影響する
- このワークフローは web / migration / scanner / slack-app の 4 イメージをビルドし、同じコミットのイメージを一括デプロイする（スキーマ非互換のマイグレーションで旧イメージが壊れるのを防ぐため）。scanner worker service（`seiton-scanner-staging`）と slack-app service（`seiton-slack-app-staging`）は Cloud Run リソースが未作成の場合スキップされる
- インフラ（GCP プロジェクト・Cloud Run・Cloud SQL 等）は `sota1235_terraform` リポジトリの `terraform/google/seiton-staging/` で管理されている

## ユーザー向けドキュメント

利用者向けのセットアップ手順・機能ガイドは `apps/web/content/docs/**/*.md` に置き、web アプリの `/docs` ルートで配信する（方針・詳細は `docs/spec-user-docs.md` を参照）。リポジトリルートの `docs/` は開発者向けスペック専用のため、ユーザー向けコンテンツを置かないこと。

### ドキュメントの更新が必須になるケース

**以下のいずれかに当てはまる変更を行った PR では、対応するドキュメントの更新を同じ PR に含めること。** ドキュメントは「今デプロイされている画面」の説明であり、コードと同一コミットでデプロイされる前提で運用している（`docs/spec-user-docs.md`）。片方だけ変わると利用者を誤った手順に誘導することになる。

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
| `integrations/components/credential-forms.tsx`（GCP フォーム） | `integrations/google-cloud.md` |
| `integrations/components/credential-forms.tsx`（Cloudflare フォーム） | `integrations/cloudflare.md` |
| `integrations/components/credential-forms.tsx`（AWS フォーム） | `integrations/aws.md` |
| `integrations/components/credential-forms.tsx`（1Password フォーム） | `integrations/1password.md` |
| `integrations/components/credential-forms.tsx`（Claude フォーム） | `integrations/anthropic.md` |
| `integrations/components/onepassword-sync-targets-dialog.tsx`（同期対象の管理） | `integrations/1password.md` |
| `integrations/[id]/components/delete-integration-dialog.tsx`（切断ダイアログ）・`integration-overview.tsx`（切断セクション） | `integrations/disconnect.md` |
| `integrations/components/integration-list.tsx`（一覧の行）・`integrations/[id]/components/integration-header.tsx`（詳細ヘッダー） | `integrations/github.md` ほか各サービスの「接続後」の手順・`integrations/scan-logs.md` |
| `integrations/components/aws-config-dialog.tsx`（接続設定の編集） | `integrations/aws.md` |
| `packages/db/src/services/managed-inventory-service.ts`（切断時のデータ処理） | `integrations/disconnect.md` |
| `jobs/scanner/src/github*.ts`（スキャン対象・呼び出す API） | `integrations/github.md` |
| `jobs/scanner/src/gcp*.ts`（スキャン対象・呼び出す API） | `integrations/google-cloud.md` |
| `jobs/scanner/src/cloudflare*.ts`（スキャン対象・呼び出す API） | `integrations/cloudflare.md` |
| `jobs/scanner/src/aws*.ts`（スキャン対象・必要な IAM 権限） | `integrations/aws.md` |
| `jobs/scanner/src/onepassword*.ts`（スキャン対象・同期候補の検出挙動） | `integrations/1password.md` |
| `jobs/scanner/src/anthropic*.ts`（スキャン対象・呼び出す API・状態同期） | `integrations/anthropic.md` |
| `settings/components/service-settings-view.tsx` ほかサービス設定系 | `settings/services.md` |
| `inventory/components/credential-fields.tsx` / `create-*-dialog.tsx` | `inventory/manual-registration.md` |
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

## ER 図の管理

- DB スキーマ（`packages/db/src/schema/`）を変更した場合は、`pnpm db:erd` を実行して `docs/erd.svg` を再生成し、同じコミットまたは PR に含めること

## 重要な設計ルール

- **NHI の値は DB に保存しない** — `identifier_hint`（末尾4文字等）のみ保存
- **マルチテナント** — 全クエリに `organization_id` を付与して論理分離
- **Slack App は HTTP モード** — Socket Mode は使用しない（Cloud Run スケールアウト対応のため）
- **サービス間認証** — slack-app → web は Google-signed ID Token で認証
- **スキーマ** — 詳細は `docs/spec-database.md` を参照

## ローカル DB への接続

- ローカルの PostgreSQL に直接クエリを実行する場合は `psql` ではなく **`pgcli`** を使うこと
  ```bash
  pgcli postgresql://postgres:postgres@localhost:5432/seiton_dev
  ```

## DB 処理の指針

- **マイグレーションは手書きで追加する** — drizzle のスナップショットは 0006 で凍結されており、`pnpm db:generate` は既存テーブルを新規作成と誤認するため使えない。`packages/db/drizzle/` に SQL を書き、`meta/_journal.json` に entry を手で追記する
  - **journal の `when` は「直前 + 1 日」で決めない**こと。並行ブランチが同じ値を取ると、drizzle は適用済み最大値より大きい `when` だけを適用するため、片方のマイグレーションが無言でスキップされる（実際に 2 回発生した）。既存最大値より大きく、かつ他ブランチと被りにくい値（例: 作成時点の実タイムスタンプ）を使う
- **複数テーブルへの書き込みはトランザクションで囲む** — 削除・更新が複数テーブルに跨る場合は `db.transaction()` を使用し、途中で失敗してもデータ不整合が発生しないようにすること
- **サービス層（`packages/db/src/services/`）に DB 操作を集約** — Route Handler では直接 INSERT/UPDATE/DELETE を行わず、サービス関数を通じて実行する。監査ログの記録もサービス層で行う

## Storybook 規約

- **配置**: コンポーネントと同じディレクトリに `*.stories.tsx` として配置
- **フォーマット**: CSF3 + `tags: ['autodocs']`
- **title 命名**: ページ階層に対応（例: `Dashboard/Integrations/ComponentName`）
- **対象**: クライアントコンポーネント（`'use client'`）を優先。サーバーコンポーネントは presentational 部分を切り出した上でストーリー化
- 詳細は `docs/STORYBOOK.md` を参照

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

**`apps/web/content/docs/` 配下のドキュメントを変更した場合は、表記揺れチェックも実行すること：**

```bash
pnpm lint:docs
```

**`.github/workflows/` を変更した場合**は、`Lint Workflows` ワークフローが actionlint（構文・式・shell）・ghalint（権限やタイムアウト等の運用ポリシー）・zizmor（セキュリティ監査）で検査する。手元で確認するには：

```bash
go install github.com/rhysd/actionlint/cmd/actionlint@latest && actionlint
go install github.com/suzuki-shunsuke/ghalint/cmd/ghalint@latest && ghalint run
pipx run zizmor --persona=regular .github/workflows/
```

アクションは**フルコミット SHA で固定**し、`# vX.Y.Z` のコメントを添えること（ghalint / zizmor が強制する）。ジョブには `permissions` と `timeout-minutes` を必ず指定する。

CI で初めて気づくのではなく、ローカルで事前に解決することで手戻りを最小化する。

## テスト方針

- **新しいロジックを実装する際は、必ず単体テストも同時に実装すること**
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

| ファイル | 内容 |
|---|---|
| `docs/SPEC.md` | プロダクト概要・データモデル・主要機能 |
| `docs/TECH_SPEC.md` | 技術スタック・アーキテクチャ・リポジトリ構成 |
| `docs/spec-database.md` | DB スキーマ詳細（全テーブル定義・インデックス） |
| `docs/spec-web.md` | Web アプリ仕様（画面・API） |
| `docs/spec-slack-app.md` | Slack App 仕様（イベント・インタラクション） |
| `docs/spec-jobs.md` | Cloud Run Jobs 仕様 |
| `docs/spec-scan-async-execution.md` | スキャン非同期実行・定期実行アーキテクチャ仕様（PostgreSQL キュー採用の経緯） |
| `docs/spec-note.md` | ノート（Note）仕様（Credential / Location の束ね管理） |
| `docs/spec-location-service-type.md` | Location のサービス / タイプ仕様・Manual インテグレーション廃止 |
| `docs/spec-unified-service.md` | サービス定義の Credential / Location 統合仕様 |
| `docs/spec-extension-sync.md` | Chrome 拡張による SaaS credential 半自動同期仕様 |
| `docs/spec-integration-credential-self-management.md` | インテグレーション認証情報のセルフインベントリ（自動管理）仕様 |
| `docs/spec-integration-1password.md` | 1Password インテグレーション（選択的アイテム同期）仕様 |
| `docs/spec-gcp-keyless.md` | Google Cloud 連携のキーレス化検討（方式比較・推奨案） |
| `docs/spec-user-docs.md` | ユーザー向けドキュメントのホスティング方針・実装ルール |
| `docs/spec-scan-logs.md` | スキャン実行ログの閲覧機能仕様（scan_logs / scan_log_entries・履歴 UI） |
| `docs/spec-inventory-lifecycle.md` | Credential / Location のライフサイクル・ステータス管理仕様（active/archived の 2 状態 + 発行元ステータス同期・要対応の導出） |
| `docs/IMPLEMENTATION_PLAN.md` | フェーズ別実装計画・進捗管理 |
| `docs/STORYBOOK.md` | Storybook ガイド（書き方・モック方法） |
