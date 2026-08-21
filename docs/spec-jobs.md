# Cloud Run Jobs 詳細仕様

## 1. Job 一覧

| Job 名 | トリガー | 概要 |
| --- | --- | --- |
| `scanner-job` | Cloud Scheduler（定期）/ Pub/Sub（手動トリガー） | 外部インテグレーションを横断してNHIの所在をスキャン |
| `risk-assessment-job` | Pub/Sub `nhi-detected` / `enrichment-completed` | 検知・更新されたNHIにポリシーを適用しリスクを評価 |
| `migration-job` | デプロイ時（CI/CD） | Drizzleマイグレーション + シード（プリセット）の実行 |

---

## 2. scanner-job

### 2.1 概要

組織に接続されているすべてのインテグレーションに対して NHI の所在（Location）をスキャンし、新規・変更・削除を検知する。

### 2.2 実行スケジュール

- デフォルト: 毎日 1 回（Cloud Scheduler: `0 2 * * *` JST）
- 手動実行: Web UI の「スキャン実行」ボタン → `POST /api/integrations/:id/scan` → Pub/Sub にメッセージをパブリッシュして Job をトリガー

### 2.3 スキャン対象と取得情報

#### GitHub

| 対象 | 取得情報 |
| --- | --- |
| Organization Secrets | Secret 名、作成日、更新日、最終更新者 |
| Repository Secrets | Secret 名、リポジトリ名、作成日、更新日、最終更新者 |
| Environment Secrets | Secret 名、環境名、リポジトリ名、作成日、更新日 |

- 使用 API: GitHub Apps REST API（`/orgs/{org}/actions/secrets`, `/repos/{owner}/{repo}/actions/secrets`）
- 認証: GitHub App Installation Token（環境変数 `GITHUB_APP_INSTALLATION_ID` で指定された Installation ID から取得）
- Organization 名: `GET /app/installations/{installation_id}` の `account.login` から動的に取得

#### Google Cloud

| 対象 | 取得情報 |
| --- | --- |
| Secret Manager | Secret 名、プロジェクト ID、作成日、更新日、最終更新者（labels から取得） |
| Service Account Keys | SA メールアドレス、キー ID、作成日、有効期限 |

- 使用 SDK: `@google-cloud/secret-manager`, Google Admin SDK
- 認証: サービスアカウント JSON（閲覧専用）

#### AWS

| 対象 | 取得情報 | 登録先 |
| --- | --- | --- |
| IAM Access Keys | ユーザー名、アクセスキー ID、作成日、ステータス | `identity_credentials`（キーの実態の所在は特定できないため Location は作らない） |
| Secrets Manager | Secret 名、ARN、作成日、最終更新日、タグ情報 | `identity_locations` |

- 使用 SDK: AWS SDK v3（`@aws-sdk/client-iam`, `@aws-sdk/client-secrets-manager`）
- 認証: IAM ロール（AssumeRole, 読み取り専用ポリシー）。キーを預からないため接続設定
  （`integrations.config` の `roleArn` / `region`、いずれも非秘密）だけで完結する

**AssumeRole の元になる認証情報（source credentials）の解決**（`jobs/scanner/src/aws-credentials.ts`）

既定では何も指定せず、AWS SDK のデフォルト認証チェーン（環境変数 → `~/.aws` →
`AWS_WEB_IDENTITY_TOKEN_FILE` → ECS → EC2 IMDS）に委ねる。EKS / ECS / EC2 / 任意の
Kubernetes / VPS はこれで賄えるため、実装側に分岐を持たない。

Google Cloud だけはメタデータサーバから ID トークンを取る経路が標準契約に乗らないため、
`SCANNER_AWS_CREDENTIAL_SOURCE=gcp-oidc` のときのみ専用の provider を差し込む
（`SCANNER_AWS_RUNTIME_ROLE_ARN` / `SCANNER_AWS_OIDC_AUDIENCE` を併用）。
ID トークンは 1 時間で失効するため、provider ごと包んで呼び出しのたびに取り直す。

> **設定先に注意**: `POST /api/integrations/:id/scan`（画面の「スキャン実行」）は
> Job を起動せず **web サービスのプロセス内で `runScan` を実行する**。そのため上記の
> 環境変数は scanner job だけでなく **web にも必要**。片方だけに設定すると
> `Could not load credentials from any providers` でスキャンが失敗する。

**エラー時の扱い**

fetch 層は例外を握りつぶして `{ items, failed }` を返す。一覧取得そのものが失敗した
場合（`failed: true`）は「対象が 0 件」と区別できないため、DB を一切変更せずに中止する。
そのまま続けると soft-delete が全 Location を削除済みにしたうえでスキャンが成功扱いになり、
権限不足がインベントリの消失として表面化してしまうため。

### 2.4 処理フロー

```
1. organizations テーブルから全テナントを取得
2. 各テナントの integrations を取得
3. インテグレーションごとに並列スキャン実行
4. 取得した Location を identity_locations テーブルと差分比較
   a. 新規: INSERT → Pub/Sub `nhi-detected` を発行
   b. 更新（更新日時変化）: UPDATE → Pub/Sub `nhi-detected` を発行
   c. 削除（前回あったが今回なし）: soft delete（deleted_at を設定）
5. スキャン結果をログに記録（scan_logs テーブル）
```

### 2.5 エラーハンドリング

- インテグレーションごとに独立して実行。1 つのインテグレーションが失敗しても他は継続。
- 連続 3 回失敗でインテグレーションのステータスを `error` に更新し、Inbox アイテムを作成。
- レート制限: GitHub API は 5,000 req/hour の制限を考慮し、リクエスト間に適切なインターバルを設ける。

---

## 3. risk-assessment-job

### 3.1 概要

対象の NHI に対して、登録されているすべてのポリシールールを評価し、違反があれば `risks` テーブルへ記録し、Inbox アイテムと Pub/Sub 通知を発行する。

### 3.2 トリガー

| トリガー | モード | 評価対象 |
| --- | --- | --- |
| Pub/Sub `nhi-detected` | イベント駆動 | メッセージに含まれる `locationId` に紐づく NHI |
| Pub/Sub `enrichment-completed` | イベント駆動 | Enrichment で更新された NHI（Credential が追加されたため再評価） |
| Pub/Sub `note-updated` | イベント駆動 | メッセージに含まれる `credentialIds` / `locationIds`（ノート変更で実効値が変わったメンバーのみ再評価。`docs/spec-note.md` §5.4 参照） |
| Cloud Scheduler（毎日 3:00 JST） | 定期バッチ | 全テナントの全 NHI（ローテーション期限チェック用） |

### 3.3 評価ロジック

```
1. 対象 NHI の Location + Credential + メタデータを取得
2. organizations の policies（enabled=true のもの）を取得
3. 各ポリシールールを評価:
   - condition.field に対応する NHI の属性値を取得
   - operator に従い condition.value と比較
   - 違反あり → risks テーブルに UPSERT（同一 nhi + policy の重複作成を防ぐ）
4. 新規リスクが生成された場合:
   a. inbox_items に type=risk のアイテムを INSERT
   b. Pub/Sub `risk-flagged` を発行（slack-app が購読）
5. 既存リスクが解消されていた場合（再評価で条件不成立）:
   - risks テーブルの status を resolved に更新
   - inbox_items の status を resolved に更新
```

### 3.4 ローテーション期限チェック（定期バッチ）

Cloud Scheduler トリガー時は、**ポリシー評価とは独立して** 全 NHI のローテーション期限を確認し、`rotation_due` 型の Inbox アイテムを生成する。

```
1. credential.rotation_period_days が設定されている全 Credential を取得
2. 各 Credential に対して判定:
   - days_until_due = (last_rotated_at + rotation_period_days) - today
   - days_until_due <= 0  → 期限超過: severity=high
   - days_until_due <= 7  → 期限近接: severity=medium
   - days_until_due > 7   → スキップ
3. 該当する Credential に対して:
   a. 既存の open/snoozed な rotation_due アイテムがあればスキップ（重複作成しない）
   b. なければ inbox_items に type=rotation_due で INSERT
   c. Pub/Sub `risk-flagged` を発行（slack-app が通知）
```

**ローテーション周期の設定箇所**
- NHI 単位: `identity_credentials.rotation_period_days`（Identity Detail 画面でインライン編集）
- 組織デフォルト: ポリシーのベースラインルール `days_since_rotation >= 90` が fallback として機能

### 3.5 ポリシー条件フィールドと評価方法

| field | 対象データ | 評価例 |
| --- | --- | --- |
| `permission` | credential.permissions（文字列） | `contains "roles/owner"` |
| `days_since_rotation` | `today - credential.last_rotated_at` | `greater_than 90` |
| `sensitivity_level` | credential.sensitivity_level | `equals "critical"` |
| `credential_linked` | nhi_links の存在有無 | `equals false` |
| `key_status` | credential.status（active/inactive） | `equals "inactive"` |

---

## 4. migration-job

### 4.1 概要

`@seiton/db`・`@seiton/credentials-db` 両方の Drizzle ORM マイグレーションを実行し、続けて `@seiton/db` のシード（サービスプリセット等）を投入する。デプロイパイプラインでアプリケーションの更新前に実行する。実装は `jobs/migration`（`drizzle-orm/postgres-js/migrator` の `migrate()` を直接呼び出す方式。`packages/credentials-db/src/migrate.ts` と同じパターン）。

シード（`packages/db/src/seeds/`）は name をキーとした upsert（`onConflictDoUpdate`）で、既存行も表示順等を seed の値へ収束させる。全体を 1 トランザクションで実行するため部分適用は残らず、デプロイごとに実行しても安全（name / location key は識別子であり、rename はマイグレーションが必要）。staging / 本番はシード単体を実行する手段を持たないため、プリセットの追加はこの job を通じて反映される（プリセットの正本は seed。マイグレーション 0016 / 0018 の SQL 投入は backfill 前提の凍結スナップショット）。

### 4.2 実行コマンド

```bash
# jobs/migration/src/index.ts が @seiton/db → @seiton/credentials-db の順に migrate() を実行し、
# 最後に @seiton/db の runSeeds() を実行する
node --import tsx/esm src/index.ts
```

### 4.3 実行タイミング

CI/CD パイプラインの中で、Cloud Run へのデプロイ**前**に実行する。新しいコードが古いスキーマに当たる時間を作らないようにするため。

```
Run migration-job → (完了を待機) → Deploy to Cloud Run → ヘルスチェック
```
