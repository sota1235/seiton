# ジョブ詳細仕様（scanner・migration）

## 1. Job 一覧

| 名前 | 起動 | 概要 |
| --- | --- | --- |
| `scanner-job` | Cloud Scheduler からの HTTP 呼び出し / 手動スキャン（キュー経由） | 外部インテグレーションを横断してNHIの所在をスキャン |
| `migration-job` | デプロイ時 | Drizzleマイグレーション + シード（プリセット）の実行 |

---

## 2. scanner-job

### 2.1 概要

組織に接続されているすべてのインテグレーションに対して NHI の所在（Location）をスキャンし、新規・変更・削除を検知する。

### 2.2 実行モデル（非同期実行・定期実行）

> 詳細: `docs/specs/spec-scan-async-execution.md`（キューの設計と規律）

- scanner は HTTP サーバー（`jobs/scanner/src/worker.ts`）で、**呼び出されたときだけ** PostgreSQL 上のキュー（pg-boss）の `scan` を空になるまで処理する。Cloud Run では Service（min=0）としてデプロイし、常駐はしない
- キューの処理: Cloud Scheduler が 2 分ごとに `POST /drain` を呼ぶ
- 定期実行: Cloud Scheduler が毎日 2:00 JST に `POST /enqueue/daily` を呼ぶ。scanner が全テナント・全インテグレーションを列挙し、1 インテグレーション = 1 ジョブとして投入してから処理する
- 漏洩の通知: `POST /drain` のたびに、新しく見つかった漏洩を Slack に送る（`docs/specs/spec-leak-matching.md` §7）
- 期限の通知: Cloud Scheduler が毎日 9:00 JST に `POST /notify/daily` を呼ぶ（`docs/specs/spec-slack-app.md` §7）
- Issue の同期: Cloud Scheduler が 5 分ごとに `POST /sync/issues` を呼ぶ（`docs/specs/spec-issue-tracker.md` §7）
- 手動実行: Web UI の「スキャン実行」ボタン → `POST /api/integrations/:id/scan` → ジョブをキューに投入して **202 Accepted** を返す（web プロセス内ではスキャンしない）
- scan_logs はジョブ投入時に `queued` で作成され、worker が `running` → `success` / `failed` に遷移させる。進行中（queued / running）のインテグレーションへの再投入は 409 で拒否される
- 単発の手動実行（障害調査用）: `INTEGRATION_ID` / `ORGANIZATION_ID` を環境変数に指定して `src/index.ts` を直接実行する（従来どおり）

### 2.3 スキャン対象と取得情報

#### ラベルからのオーナーチーム・管理者の設定

Google Cloud（Secret Manager のラベルとアノテーション）、AWS（Secrets Manager のタグ）、1Password（アイテムのタグ）では、`integrations.config` の `teamLabelKey` / `adminLabelKey` で指定したキーの値から、Location のオーナーチームと管理者を設定する。どちらも未設定なら何もしない。設定画面の初期値は `seiton-team` / `seiton-owner`。

- 登録・更新のときに、読みやすい名前も入れる（`jobs/scanner/src/location-name.ts`。[ADR 044](../adr/044-generated-location-names.md)）
- Location の登録・更新の後、同じトランザクションで `applyOwnerLabels`（`jobs/scanner/src/location-owners.ts`）を呼ぶ。今回見つかった Location だけを対象にする
- 照合の規則と、人が追加した管理者との関係は [ADR 031](../adr/031-owners-from-labels.md)
- 照合できない値は info としてスキャン履歴に残す（`partial` にはしない）

#### GitHub

| 対象 | 取得情報 |
| --- | --- |
| Organization Secrets | Secret 名、作成日、更新日、最終更新者 |
| Repository Secrets | Secret 名、リポジトリ名、作成日、更新日、最終更新者 |
| Environment Secrets | Secret 名、環境名、リポジトリ名、作成日、更新日 |
| Deploy Keys | キー ID、タイトル、リポジトリ名、読み取り専用かどうか |

- 使用 API: GitHub Apps REST API（`/orgs/{org}/actions/secrets`, `/repos/{owner}/{repo}/actions/secrets`, `/repos/{owner}/{repo}/environments/{environment_name}/secrets`, `/repos/{owner}/{repo}/keys`）
- 認証: GitHub App Installation Token（接続時に登録した App ID・秘密鍵・Installation ID から取得）
- Organization 名: `GET /app/installations/{installation_id}` の `account.login` から取得

#### Google Cloud

| 対象 | 取得情報 |
| --- | --- |
| Secret Manager | Secret 名、プロジェクト ID、作成日、更新日、最終更新者（labels から取得） |
| Service Account Keys | SA メールアドレス、キー ID、作成日、有効期限、状態（有効 / 無効） |
| API Keys | キー ID、表示名、制限の内容 |

- 認証: テナント専用サービスアカウントの権限借用（キーレス）、またはサービスアカウントキー（`docs/specs/spec-gcp-keyless.md`）
- 範囲: 組織全体（フォルダを再帰的にたどる）、または単一プロジェクト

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

#### OpenAI

| 対象 | 取得情報 |
| --- | --- |
| Project API Keys | キー ID、名前、伏せ字入りの値、状態（active / inactive）、プロジェクト、所有者、所有者のアクセス状況、作成日、有効期限、最終使用日時 |
| Admin API Keys | キー ID、名前、伏せ字入りの値、所有者、作成日、有効期限、最終使用日時（状態は返らない） |

- 使用 API: OpenAI Admin API（`GET /v1/organization/projects`、`GET /v1/organization/projects/{project_id}/api_keys`、`GET /v1/organization/admin_api_keys`。`after` カーソルでページング）
- 認証: Admin API Key（Bearer。必要な権限は `api.management.read`）
- どちらも `identity_credentials` として保存（keyType: `Project API Key` / `Admin API Key`）。Location は作成しない（設置先は Admin API から分からない）
- 突合は `issuer_credential_id`（OpenAI の `id`）で行う。見つからなければ、発行元 ID が未設定で部分ヒントの合う行を引き取る。伏せ字の見せ方は保証されていないため、`openaiKeyHintsMatch` で先頭と末尾の見えている範囲が矛盾しないかを比べる
- 預かっている Admin API Key 自身も一覧に現れる。管理 Credential と突き合わせ、二重登録しない（`spec-integration-credential-self-management.md` §3）
- 所有者がプロジェクトから外れたキーは API の既定では返らないため、`owner_project_access=any` を付けて含める。`status` は、履歴の取得に対応していない組織で `all` が 400 になるため渡さない
- 部分失敗: 一部のプロジェクトのキー取得に失敗した場合は警告を残して続行し、そのプロジェクトの Credential を消失判定から外す（`issuer_scope` = プロジェクト ID）。Admin API Key の一覧の失敗も警告のみ。429 / 5xx は `Retry-After` に従って送り直す。預かったキー自身が一覧に居ない回は、一覧を正しく読めていないとみなし、Admin API Key の消失判定をしない。プロジェクト一覧、または全プロジェクトのキー取得に失敗した場合はスキャン失敗
- アーカイブ済みのプロジェクトはキー一覧を取得できないため対象外。アーカイブすると、そのキーは「発行元から消えた」扱いになる

#### Devin

| 対象 | 取得情報 | 登録先 |
| --- | --- | --- |
| Secrets | シークレット ID、名前、種別、公開範囲、作成者、作成日、更新日（値は API から取得できない。`note` は取り込まない） | `identity_locations`（`devin_secret`） |
| Service User API Keys（Enterprise 全体のみ） | キー ID、名前、状態、service user とロール、作成日、有効期限、最終使用日 | `identity_credentials`（keyType: `Service User API Key`） |

- 使用 API: Devin API v3（`GET /v3/organizations/{org_id}/secrets`、`/v3/enterprise/organizations`、`/v3/enterprise/members/service-users`、`/v3beta1/enterprise/service-users/{id}/api-keys`、`/v3/self`）。API キーの一覧だけは beta
- 認証: service user の API キー（Bearer）。必要な権限は `apps/web/content/docs/integrations/devin.md`
- 範囲: 接続時に、1 つの組織か Enterprise 全体かを選ぶ（[ADR 022](../adr/022-devin-scan-scope.md)）
- 「状態が取れる」クラスの連携として `issuer_status`（`active` / `revoked` / `expired` / `inactive`）を同期する。API は状態を文字列で返さないため、`revoked_at`・`expires_at`・`is_active` と、service user の削除・期限から決める
- 初めて見つけた時点で `active` でないキーと、スキャンに使っているキーと同じ service user のキーは登録しない。登録済みのものは同期を続ける
- 一部の組織・service user の取得に失敗したときは、その分だけをアーカイブ・消失の判定から除き、`partial` にする。Secrets と API キーがどちらも取れないときは失敗にする
- 接続先は `api.devin.ai` 固定。専用環境（`*.devinenterprise.com`）には対応していない

#### AWS

| 対象 | 取得情報 | 登録先 |
| --- | --- | --- |
| IAM Access Keys | ユーザー名、アクセスキー ID、作成日、ステータス | `identity_credentials`（キーの実態の所在は特定できないため Location は作らない） |
| Secrets Manager | Secret 名、ARN、作成日、最終更新日、タグ情報 | `identity_locations` |

- 使用 SDK: AWS SDK v3（`@aws-sdk/client-account`, `@aws-sdk/client-iam`, `@aws-sdk/client-secrets-manager`）
- 認証: IAM ロール（AssumeRole, 読み取り専用ポリシー）。キーを預からないため接続設定
  （`integrations.config` の `roleArn` / `regions`、いずれも非秘密）だけで完結する。複数リージョンに対応する前の接続は
  `region`（文字列）を持つため、`awsRegionsFromConfig` で両方を読む
- リージョン: Secrets Manager は `regions` のすべてを、IAM は 1 回だけスキャンする。`regions` が `'all'` なら、
  `account:ListRegions` でアカウントの有効なリージョンをスキャンのたびに調べる（既定）。一覧を取れなければ中止する
- ExternalId: AssumeRole には常に組織 ID を渡す（`packages/shared/src/aws-external-id.ts`）。
  値はサーバー側で決め、API の入力や `integrations.config` からは受け取らない
- 信頼ポリシーの確認: ロールを使う前に、ランダムな ExternalId で AssumeRole を試す。
  拒否されれば条件があるとみなして続ける。成功した場合（条件が無い）と、拒否以外の理由で確かめられなかった場合は、
  ロールを使わずにスキャンを中止する（[ADR 033](../adr/033-require-aws-external-id.md)）。
  この確認を入れる前に取り込んだ行は、自動では片付けない。運用者が [aws-external-id-audit.md](../guides/aws-external-id-audit.md) の手順で調べる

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
Secrets Manager は、一部のリージョンだけ失敗したときは残りを反映して警告を残し（`partial`）、
失敗したリージョンの Location を soft-delete の対象から外す。`regions` が `'all'` のとき、SCP による拒否は警告にせず info で記録する
（使わせていないリージョンのために、毎回 `partial` になるのを防ぐ）。

### 2.4 処理フロー

```
1. キューからジョブを取り出し、scan_logs を running にする
2. インテグレーションの種別に応じたスキャナで外部サービスから一覧を取得
3. identity_locations / identity_credentials と差分比較
   a. 新規・更新: INSERT / UPDATE
   b. 前回あったが今回ない Location: アーカイブ（archived_at を設定）
   c. 前回あったが今回ない Credential: issuer_missing_since を記録（アーカイブは人が行う）
4. 結果を scan_logs / scan_log_entries に記録
```

### 2.5 エラーハンドリング

- 1 インテグレーション = 1 ジョブで、1 つの失敗は他に影響しない。失敗したジョブは 2 回までリトライする
- 一覧の取得に失敗したときは「無くなった」と区別できないため、アーカイブしない
- 一部だけ失敗したスキャンは `partial` とし、警告を `scan_log_entries` に残す（`docs/specs/spec-scan-logs.md`）
- レート制限: GitHub は `@octokit/plugin-throttling` で待ってから再試行する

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
誤認しないため）。IAM / API Keys の取得失敗でも継続し、そのプロジェクトの、その種別の Credential の消失判定だけを見送る。
ただし**どのプロジェクトでも、シークレット・サービスアカウント・API キーの一覧を 1 つも取得できなかった場合**は、
認証・権限そのものの問題（キー失効等）とみなしてスキャン全体を失敗させる。Secret Manager の失敗だけで
判断しないのは、API を使っていない単一プロジェクトの構成でスキャンが失敗し続けるのを防ぐため。

**Secret Manager API が無効だと確認できたプロジェクト**は、「見えなかった」とは区別する（[ADR 016](../adr/016-archive-locations-of-disabled-api.md)）。

- 既存の `identity_locations` を `archived_reason = 'api_disabled'` でアーカイブし、警告ではなく info を記録する
- 無効だと確認できるのは、エラーの詳細（`google.rpc.ErrorInfo`）が `SERVICE_DISABLED` で、`consumer` が
  スキャン対象のプロジェクト自身を指すときだけ。番号と ID の対応は `projects.get` で調べ、調べられなければ「見えなかった」とみなす
- API が有効に戻り、再び見つかれば復元する。見つからなければ `archived_reason` だけを消す（通常の削除と同じ扱いにする）

プロジェクト単位の取得失敗やスキップは `scan_log_entries` に警告として記録され、`scan_logs` の
ステータスは `partial` になる。原因は Web UI のスキャン履歴（`/integrations/:id/scan-logs`、admin のみ。
`docs/specs/spec-scan-logs.md`）で確認できる。網羅的な生ログが必要な場合は従来どおり Cloud Run のログ
（スキャンは scanner worker が実行するため `seiton-scanner-staging` 側）の `[scanner]` 行を参照する。

```bash
gcloud logging read \
  'resource.labels.service_name="seiton-scanner-staging" AND textPayload:"[scanner]"' \
  --project <staging project> --limit 50 --freshness 1h
```

---

## 3. risk-assessment-job（廃止）

ポリシーで NHI を評価し、違反を保存するジョブ。今はなく、対応が必要なものは Inbox のタスクとして導出する。理由は [ADR 014](../adr/014-retire-risk-engine.md) を参照。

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
