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

### 2.2 実行モデル（非同期実行・定期実行）

> 詳細: `docs/spec-scan-async-execution.md`（PostgreSQL キュー採用の経緯・設計規律）

- scanner は **常駐 worker**（`jobs/scanner/src/worker.ts`）として動き、PostgreSQL 上のジョブキュー（pg-boss）の `scan` キューを購読して実行する。Cloud Run では **Service**（内部向け・`/healthz` でヘルスチェック）としてデプロイする
- 定期実行: 毎日 2:00 JST（pg-boss の cron スケジュール。Cloud Scheduler は使わない）。worker が全テナント・全インテグレーションを列挙し、1 インテグレーション = 1 ジョブとして投入する
- 手動実行: Web UI の「スキャン実行」ボタン → `POST /api/integrations/:id/scan` → ジョブをキューに投入して **202 Accepted** を返す（web プロセス内ではスキャンしない）
- scan_logs はジョブ投入時に `queued` で作成され、worker が `running` → `success` / `failed` に遷移させる。進行中（queued / running）のインテグレーションへの再投入は 409 で拒否される
- 単発の手動実行（障害調査用）: `INTEGRATION_ID` / `ORGANIZATION_ID` を環境変数に指定して `src/index.ts` を直接実行する（従来どおり）

### 2.3 スキャン対象と取得情報

#### GitHub

| 対象 | 取得情報 |
| --- | --- |
| Organization Secrets | Secret 名、作成日、更新日、最終更新者 |
| Repository Secrets | Secret 名、リポジトリ名、作成日、更新日、最終更新者 |
| Environment Secrets | Secret 名、環境名、リポジトリ名、作成日、更新日 |

- 使用 API: GitHub Apps REST API（`/orgs/{org}/actions/secrets`, `/repos/{owner}/{repo}/actions/secrets`）
- 認証: GitHub App Installation Token（インテグレーションごとに credentials DB へ保存した App ID・Private Key・Installation ID から取得。環境変数の GitHub App は使わない）
- Organization 名: `GET /app/installations/{installation_id}` の `account.login` から動的に取得

#### Google Cloud

| 対象 | 取得情報 |
| --- | --- |
| Secret Manager | Secret 名、プロジェクト ID、作成日、更新日、最終更新者（labels から取得） |
| Service Account Keys | SA メールアドレス、キー ID、作成日、有効期限 |

- 使用 SDK: `@google-cloud/secret-manager`, Google Admin SDK
- 認証: サービスアカウント JSON（閲覧専用）

#### Cloudflare

| 対象 | 取得情報 |
| --- | --- |
| Workers Secrets | シークレット名、種別、スクリプト名（値は API から取得できない） |
| Account API Tokens | トークン ID、名前、ステータス、発行日、有効期限、最終使用日、権限グループ名 |

- 使用 API: Cloudflare REST API v4（`/accounts/{account_id}/workers/scripts`, `/accounts/{account_id}/workers/scripts/{script_name}/secrets`, `/accounts/{account_id}/tokens`）
- 認証: API トークン（Bearer。必要権限: Account API Tokens Read / Workers Scripts Read）
- Workers Secrets は `identity_locations`（`cloudflare_workers_secret`）、Account API Tokens は `identity_credentials`（keyType: `Account API Token`、作成のみ・削除はユーザー判断）として保存
- スキャンに使用しているトークン自身は verify API（`/accounts/{account_id}/tokens/verify` → `/user/tokens/verify`）で ID を特定し、Credential の作成対象から除外する（セルフインベントリの管理 Credential と二重登録しないため）。verify で自身の ID を特定できなかった回は、どれが自分か判別できないままの登録が恒久的な二重登録になるため、トークン Credential の作成自体を見送り次回スキャンに委ねる（location の取り込み・soft-delete は通常どおり実行する）

#### Anthropic（Claude）

| 対象 | 取得情報 |
| --- | --- |
| API Keys | キー ID、名前、部分ヒント（`sk-ant-api03-R2D...igAA`）、状態（active / inactive / archived）、ワークスペース ID、作成日、作成者 |

- 使用 API: Anthropic Admin API（`GET /v1/organizations/api_keys`、`GET /v1/organizations/workspaces`。`after_id` カーソルでページング）
- 認証: Admin API Key（`x-api-key` ヘッダー + `anthropic-version`）
- API Keys は `identity_credentials`（keyType: `API Key`、作成のみ・アーカイブはユーザー判断）として保存。Location は作成しない（設置先は Admin API から分からない）
- 「状態が取れる」クラスの連携（`spec-inventory-lifecycle.md` §6.1）として、存在の同期に加えて `issuer_status` / `issuer_credential_id` を `syncCredentialPresence` の `issuerStateById` で毎スキャン同期する。突合は `issuer_credential_id`（Anthropic の `id`）で行い、同じ部分ヒントで手動登録された行（発行元 ID 未設定）は引き取る
- Admin API Key 自身を列挙する API は無いため Cloudflare のような自己除外は不要。ワークスペース一覧の取得失敗は警告のみで継続する（キー一覧の取得失敗はスキャン失敗）

#### AWS

| 対象 | 取得情報 | 登録先 |
| --- | --- | --- |
| IAM Access Keys | ユーザー名、アクセスキー ID、作成日、ステータス | `identity_credentials`（キーの実態の所在は特定できないため Location は作らない） |
| Secrets Manager | Secret 名、ARN、作成日、最終更新日、タグ情報 | `identity_locations` |

- 使用 SDK: AWS SDK v3（`@aws-sdk/client-iam`, `@aws-sdk/client-secrets-manager`）
- 認証: IAM ロール（AssumeRole, 読み取り専用ポリシー）。キーを預からないため接続設定
  （`integrations.config` の `roleArn` / `region`、いずれも非秘密）だけで完結する

**外部 ID（confused deputy 対策）**

全テナントのスキャンを同じ AWS プリンシパルから AssumeRole するため、信頼ポリシーが
プリンシパルしか見ていないロールは、ロール ARN を知っている他テナントが自分の
インテグレーションに登録するだけで seiton 経由で読めてしまう。これを防ぐため:

- AssumeRole には必ず**組織ごとに固有の外部 ID**（`sts:ExternalId`）を付ける。値は
  `awsExternalIdForOrganization(organizationId)`（`packages/shared/src/aws-external-id.ts`、
  `seiton-<組織 ID>`）で、**インテグレーションを所有する組織（DB の行）から導出する**。
  設定値（`integrations.config`）やクライアントの入力からは受け取らない
- 利用者は、ロールの信頼ポリシーで自組織の外部 ID を必須にする（web が接続フォームと
  接続設定に表示する。秘密情報ではない）
- 条件の有無は seiton の側から見えないため、スキャンのたびに**別組織の形をした外部 ID での
  AssumeRole が拒否されること**を実際に試す（`assertRoleRejectsForeignExternalId`）。通ってしまう
  ロールは `AWSExternalIdNotEnforcedError` でスキャンを中止する（fail closed）。検証用の呼び出しは
  外部 ID 以外を本番の呼び出しと同一にし、外部 ID は毎回ランダムに生成する
- 拒否（`AccessDenied`）以外で検証に失敗した場合（認証情報が無い・STS に届かない等）も、
  検証できていないため続行しない
- 検証は scanner でしか行えない（web は AWS の認証情報を持たない）。そのため接続時ではなく
  スキャン時に判明し、スキャン履歴に失敗として表示される

**AssumeRole の元になる認証情報（source credentials）の解決**（`jobs/scanner/src/aws-credentials.ts`）

既定では何も指定せず、AWS SDK のデフォルト認証チェーン（環境変数 → `~/.aws` →
`AWS_WEB_IDENTITY_TOKEN_FILE` → ECS → EC2 IMDS）に委ねる。EKS / ECS / EC2 / 任意の
Kubernetes / VPS はこれで賄えるため、実装側に分岐を持たない。

Google Cloud だけはメタデータサーバから ID トークンを取る経路が標準契約に乗らないため、
`SCANNER_AWS_CREDENTIAL_SOURCE=gcp-oidc` のときのみ専用の provider を差し込む
（`SCANNER_AWS_RUNTIME_ROLE_ARN` / `SCANNER_AWS_OIDC_AUDIENCE` を併用）。
ID トークンは 1 時間で失効するため、provider ごと包んで呼び出しのたびに取り直す。

> **設定先**: スキャンはすべて scanner worker が実行するため、上記の環境変数は
> **scanner worker のみ**に設定する（web には不要。手動スキャンもキュー経由で
> worker が実行する）。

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

### 2.6 Google Cloud スキャンの診断

スキャン結果が 0 件になる場合の切り分け用に、スキャナー本体と同じ API 呼び出しを行い
失敗したものをステータスコード付きで表示するスクリプトを用意している。

```bash
# 組織スキャンの診断
pnpm --filter @seiton/scanner run diagnose:gcp -- --key ./sa-key.json --org 123456789012

# 単一プロジェクトスキャンの診断
pnpm --filter @seiton/scanner run diagnose:gcp -- --key ./sa-key.json --project my-project-id
```

`--key` の相対パスは**コマンドを実行したディレクトリ**を起点に解決する（pnpm の `INIT_CWD`）。
サービスアカウントキーはリポジトリに含めないこと（`*-key.json` / `service-account*.json` は
`.gitignore` 済み）。

出力される項目:

| 項目 | 意味 |
| --- | --- |
| `private_key の検証` | キー JSON の `private_key` が PEM としてパースできるか |
| `Google 側の公開鍵との照合` | 手元の鍵が Google 側に存在するか（認証不要の公開エンドポイントで確認） |
| `ローカル時刻` | Google のサーバー時刻とのずれ（大きいと JWT が拒否される） |
| `アクセストークンの取得` | 鍵が Google に受け付けられるか。ここが失敗するなら権限・API ではなく鍵の問題 |
| `サービスアカウント自身の参照` | サービスアカウントが存在し、無効化されていないか |
| `organizations.get` | 組織 ID が正しく、参照権限（`roles/browser` 等）があるか |
| `projects.list（組織直下のみ）` | 組織直下のプロジェクトのみの列挙（フォルダ構成の切り分け用） |
| `フォルダ再帰列挙` | **スキャナー本体と同じ列挙。** ここが 0 件ならスキャンは何も検出せず完了する |
| `projects.search` | サービスアカウントから見える全プロジェクト |
| プロジェクト単位 | Secret Manager / SA / SA キー / API キーの取得可否と件数 |

Cloud Resource Manager v3 の `projects.list` は**指定した親の直下のプロジェクトしか返さない**ため、
`fetchOrganizationProjects` は `folders.list` でフォルダを再帰的にたどって全プロジェクトを収集する
（深さ上限は GCP のフォルダ最大階層に合わせて 10）。フォルダの列挙には組織レベルの
`roles/browser` が必要（プロジェクト個別付与では継承されない）。

**プロジェクト列挙の失敗はスキャン全体の失敗として扱う**（他の fetch と異なりエラーを
握りつぶさない）。列挙失敗を「0 件」として続行すると、後段の soft-delete が既存の
`identity_locations` を全件削除してしまうため。列挙が成功して本当に 0 件の場合のみ
soft-delete まで進む。

**0 件になりやすい原因**:

1. サービスアカウントに組織レベルの `roles/browser` がない（`projects.list` / `folders.list` が PERMISSION_DENIED → スキャン失敗として記録）
2. サービスアカウントの所属プロジェクトで Cloud Resource Manager API が無効（同上）
3. スキャン対象プロジェクトで IAM / Secret Manager / API Keys API が無効

鍵が Google 側に存在するかは、認証なしで公開されている証明書一覧と突き合わせて判定できる。
自己署名 JWT の検証に使われるエンドポイントで、サービスアカウントの全てのキーの公開鍵が
key id をキーにした JSON で返る。

```bash
curl -s "https://www.googleapis.com/robot/v1/metadata/x509/<service account email>" | jq 'keys'
```

鍵は読めるがトークンが取得できない場合（`invalid_grant: Invalid JWT Signature.` や
API 側の `UNAUTHENTICATED`）は、キーが Google 側から削除されている・サービスアカウントが
無効化されている・キー JSON が破損して別の鍵になっている、のいずれか。診断スクリプトの
「認証の診断」セクションで API 呼び出しの前に切り分けられる。

保存された `private_key` が壊れている場合（literal な `\n` のまま貼られた等）は、全ての API 呼び出しが
`error:1E08010C:DECODER routines::unsupported` で失敗する。これは
`createGCPClients`（`jobs/scanner/src/gcp.ts`）と接続時のバリデーション
（`normalizeServiceAccountKeyJson`）で弾き、スキャンを失敗させるようにしてある。

1〜2 はスキャン失敗として `scan_logs` に記録される。3 のうち Secret Manager の取得失敗は
プロジェクト単位で許容してスキャンを継続するが、**失敗したプロジェクトの既存
`identity_locations` は soft-delete の対象から除外する**（「見えなかった」を「削除された」と
誤認しないため）。ただし**対象の全プロジェクトで失敗した場合**は個別の API 無効ではなく
認証・権限そのものの問題（キー失効等）の可能性が高いため、スキャン全体を失敗させる。
IAM / API Keys の取得失敗は Credential 作成（追加のみ）のスキップにとどまるため従来どおり継続する。

プロジェクト単位の取得失敗やスキップは `scan_log_entries` に警告として記録され、`scan_logs` の
ステータスは `partial` になる。原因は Web UI のスキャン履歴（`/integrations/:id/scan-logs`、admin のみ。
`docs/spec-scan-logs.md`）で確認できる。網羅的な生ログが必要な場合は従来どおり Cloud Run のログ
（スキャンは scanner worker が実行するため `seiton-scanner-staging` 側）の `[scanner]` 行を参照する。

```bash
gcloud logging read \
  'resource.labels.service_name="seiton-scanner-staging" AND textPayload:"[scanner]"' \
  --project <staging project> --limit 50 --freshness 1h
```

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
