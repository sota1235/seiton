# スキャン非同期実行・定期実行アーキテクチャ仕様

## 1. 背景と課題

### 1.1 導入前の実装

> この章は、本仕様を作った時点（2026-08）の状態と課題を書いている。今の構成は §3 以降を参照。

- Web UI の「スキャン実行」（`POST /api/integrations/:id/scan`）は、**web サービスのプロセス内で `@seiton/scanner` の `runScan` を直接 import して同期実行**している
- scanner の Cloud Run Job（`seiton-scanner-staging`）は存在するが、起動手段は手動の `gcloud run jobs execute` のみで、**定期実行（Cloud Scheduler）は未構築**

### 1.2 同期実行の問題点

| 問題 | 内容 |
| --- | --- |
| リクエストタイムアウト | スキャンは対象が増えると数分かかる。Cloud Run のリクエストタイムアウトや LB のタイムアウトで途中終了するリスクがある |
| スケールインで中断 | web サービスのインスタンスがスケールインすると実行中のスキャンが失われる |
| 環境変数の二重管理 | scanner の実行環境設定（例: `SCANNER_AWS_CREDENTIAL_SOURCE`）を web にも設定する必要があり、片方だけ設定して失敗する事故が実際に起きている |
| リソース競合 | 重いスキャンが web の CPU/メモリを奪い、UI のレスポンスに影響する |
| 多重実行 | 「スキャン実行」を連打すると同じインテグレーションのスキャンが並走する |

### 1.3 要件

1. **Web からのスキャン実行を非同期化する** — API はキューへの投入だけを行い即座に返す。実行は scanner 側のプロセスが担う
2. **定期実行を実現する** — 全テナント・全インテグレーションを毎日自動スキャンする
3. **Google Cloud に過度に依存しない** — Pub/Sub・Cloud Scheduler・Cloud Tasks 等のマネージドサービスを必須にしない。ローカル開発・他クラウド・セルフホストでも同じ仕組みが動くこと

## 2. アーキテクチャ選定

### 2.1 方式

既存の PostgreSQL をジョブキューとして使い、scanner を web から切り離す。比較した案と理由は [ADR 005](../adr/005-postgres-scan-queue.md) を参照。

### 2.2 キューライブラリ: pg-boss

自前実装ではなく **[pg-boss](https://github.com/timgit/pg-boss)**（MIT ライセンス）を採用する。

- `SKIP LOCKED` ベースのジョブ取得・リトライ（指数バックオフ）・アーカイブを備えた実績あるライブラリ
- **cron スケジュール機能を内蔵**（`schedule()`。タイムゾーン指定可）。ただし今の構成では使っておらず、日次実行は Cloud Scheduler に任せている（§7 参照）
- `singletonKey` による重複ジョブ抑止を備え、「スキャン実行」連打対策が実装なしで手に入る
- スキーマは専用スキーマ（`pgboss`）に自動作成され、アプリのスキーマ（Drizzle 管理）と衝突しない

> **自前テーブル案との比較**: `scan_jobs` テーブル + SKIP LOCKED ポーリングの自前実装も可能だが、リトライ・スケジュール・多重発火防止・完了ジョブの掃除を全部自作することになる。pg-boss はこれらを含んで依存が `pg` のみと軽く、負債が小さい。

### 2.3 可搬性の担保（ポート/アダプタ）

将来メッセージ基盤を差し替えられるよう、アプリコードは pg-boss を直接呼ばず、薄いインターフェースを経由する。

```typescript
// packages/queue/src/types.ts（新設パッケージ）
export interface ScanQueue {
  /** スキャンジョブを投入する。同一 integrationId の未実行ジョブがあれば投入しない */
  enqueueScan(input: { integrationId: string; organizationId: string; trigger: 'manual' | 'scheduled' }): Promise<{ enqueued: boolean }>
}
```

実装は当面 `PgBossScanQueue` のみ。Pub/Sub や SQS が必要になった場合はアダプタを追加する（アプリ側は無変更）。

**pg-boss からの脱却を容易にするための規律**（実装時に必ず守ること）:

1. **pg-boss を `packages/queue` に閉じ込める** — アプリコード（web / scanner / サービス層）は `ScanQueue` インターフェースのみ import し、pg-boss の型・API・例外をパッケージ外に漏らさない
2. **インターフェースはドメインの語彙で切る** — `send()` / `work()` のような汎用キュー API を模倣せず、`enqueueScan()` / `drainScanQueue()` のように本製品がキューに求める操作だけを狭く定義する
3. **状態の真実は `scan_logs` に置く** — ジョブペイロードは ID のみ。進捗・結果・履歴は scan_logs が持ち、UI・サービス層は pgboss スキーマを直接読まない。移行時はキューを空にして切り替えるだけで済む
4. **キュー固有機能への依存は代替可能な範囲に留める** — リトライは冪等性（差分同期）で吸収。`singletonKey` は「enqueue 前に scan_logs の queued/running を確認する」で代替可能。cron はインターフェース経由なので外部スケジューラ（Cloud Scheduler / EventBridge 等）から `enqueueScan` を叩く形に差し替え可能
5. **`InMemoryScanQueue`（テスト用フェイク）を用意する** — アプリ側の単体テストは pg-boss なしで通す。同じ契約テストを両実装に当て、インターフェースだけに依存できていることを常時検証する

なお「ジョブ投入と scan_logs INSERT の同一トランザクション」（§4.2）は Postgres キュー固有の利点であり、他キューへの移行時は outbox パターンでの代替が必要になる。この依存はアダプタ実装内に閉じ込める。

## 3. 全体アーキテクチャ

```
┌─────────────┐  enqueueScan()   ┌──────────────────────┐
│   web       │ ───────────────▶ │  PostgreSQL           │
│ (Next.js)   │   202 Accepted   │  ├─ アプリスキーマ     │
└─────────────┘                  │  └─ pgboss スキーマ    │
                                 └──────────┬───────────┘
                                            │ fetch (SKIP LOCKED)
                                            ▼
                                 ┌──────────────────────┐
                                 │  scanner              │
                                 │ (min=0 / 呼び出し駆動) │
                                 │  ├─ POST /drain       │──▶ GitHub / GCP / AWS / Cloudflare
                                 │  └─ POST /enqueue/daily│──▶ 全テナント分の scan を enqueue
                                 └──────────▲───────────┘
                                            │ HTTP (OIDC)
                                 ┌──────────┴───────────┐
                                 │  Cloud Scheduler      │
                                 │  ├─ heartbeat (*/2)   │
                                 │  └─ daily (2:00 JST)  │
                                 └──────────────────────┘
```

- **web**: スキャン API はジョブ投入のみ。`@seiton/scanner` への依存を撤去する
- **scanner**: Cloud Run **Service（min=0・呼び出し駆動ドレイン）**。常駐ポーリング（pg-boss の `work()`）は行わず、HTTP で叩かれたときだけ `drainScanQueue()` でキューを空になるまで処理して返す。待機中は 0 インスタンスに縮小するため常時課金が発生しない
- **スケジューラ**: **Cloud Scheduler** が駆動する。heartbeat（2 分毎）が `POST /drain` を叩いてキューを処理し、日次（2:00 JST）が `POST /enqueue/daily` で全テナント分を投入してからドレインする

> **注**: min=0 の Cloud Run はリクエスト処理中しか CPU・インスタンスの生存が保証されないため、pg-boss 内蔵 cron（`schedule()`）による常駐スケジューリングは使えない。日次実行は Cloud Scheduler に委譲している（§7 参照）。

## 4. 詳細設計

### 4.1 ジョブ定義

| 項目 | 値 |
| --- | --- |
| キュー名 | `scan` |
| ペイロード | `{ integrationId, organizationId, trigger: 'manual' \| 'scheduled', scanLogId }` |
| singletonKey | `integrationId`（キュー待ち中の同一インテグレーションの重複投入を防ぐ） |
| リトライ | 2 回、指数バックオフ。スキャンは差分同期のため再実行安全（冪等） |
| タイムアウト | scanner 側の時間上限は 25 分。キュー側の expire（expireIn）は 30 分で、scanner が落ちた場合の保険（§4.6） |

定期実行は**キューを介さず** Cloud Scheduler が `POST /enqueue/daily`（`0 2 * * *`、`Asia/Tokyo`）を直接叩き、ハンドラが全テナント・全インテグレーションを列挙して `scan` キューへ投入する。当初案の第 2 キュー `scan-schedule` は、pg-boss 内蔵 cron の廃止に伴い削除した（§7 参照）。

### 4.2 scan_logs のライフサイクル変更

`queued` ステータスを追加し、**ジョブ投入時点で scan_logs 行を作成**する。UI は既存の scan_logs 参照だけで「待機中 → 実行中 → 完了/失敗」を表示できる。

| 状態 | 誰がいつ書くか |
| --- | --- |
| `queued` | web（またはスケジューラ）がジョブ投入と同時に INSERT |
| `running` | worker がジョブ取得時に UPDATE |
| `success` / `failed` | worker がスキャン完了時に UPDATE（現行どおり） |

- ジョブ投入と `queued` 行の INSERT は**同一トランザクション**で行う（PostgreSQL をキューに使う利点。キューだけ入って行がない/行だけあってキューにない、という不整合が起きない）
- 失敗した試行は、その都度 scanner（`runScan`）が `failed` に更新する（再試行で実行されると同じ行が `running` に戻り、最後の試行の結果が残る）。scanner 側の時間上限で打ち切った場合も `failed` になる（§4.6）
- scanner が落ちて、キュー側の expire でジョブが失敗になった場合は、`scan_logs` を更新する主体がいないため `running` のまま残る。開始から 1 時間（`SCAN_LOG_RUNNING_TIMEOUT_MS`）を過ぎた `running` の行は、同じインテグレーションの次のスキャンの開始時に `interrupted` へ回収する（`recoverStaleRunningScanLogs`）。当初案の「pg-boss の失敗フックで `failed` に更新する」は実装していない

### 4.3 API の変更

`POST /api/integrations/:id/scan`

- **変更前**: `runScan` を同期実行し、完了後に `{ ok: true }` / 500
- **変更後**: `enqueueScan` を呼び **202 Accepted** + `{ scanLogId }` を返す。既に同一インテグレーションのジョブが `queued`/`running` の場合は 409 Conflict（UI は「実行中です」を表示）
- Route Handler から `@seiton/scanner` の import を撤去（web のバンドル・環境変数要件から scanner 由来のものが消える）

UI（Integrations 画面）は実行結果の同期待ちをやめ、scan_logs のポーリング（既存の一覧取得）で状態を反映する。

### 4.4 scanner worker

- エントリポイントを `src/index.ts`（単発 CLI）と分けて `src/worker.ts` を新設。HTTP サーバーとして次を提供する（§7 で常駐購読から改訂）
  - `POST /drain`: `drainScanQueue()` で scan キューを空になるまで処理。ジョブごとに `scanLogId` を `running` に更新して `runScan` を実行する
  - `POST /enqueue/daily`: 全テナント列挙 → `scan` キューへ投入したうえで、そのままドレインする
  - `GET /healthz`: Cloud Run のヘルスチェック用。**pg-boss の初期化より先に listen する**（初期化中にプローブが connection-refused で落ちるのを防ぐ）
- 単発 CLI（`INTEGRATION_ID`/`ORGANIZATION_ID` 環境変数）は障害調査用にそのまま残す
- グレースフルシャットダウン: SIGTERM で新規ジョブ取得を止め、実行中ジョブの完了を待つ（Cloud Run のシャットダウン猶予 10 秒では完了しない場合があるが、expire → リトライで自己回復する）

### 4.5 同時実行制御

- worker のジョブ並列度（`batchSize`）は 2〜3 程度から開始（外部 API のレート制限が実質の上限）
- worker を複数インスタンスにしても SKIP LOCKED により同一ジョブの二重実行は起きない。当面は 1 インスタンスで十分

### 4.6 タイムアウトと打ち切り

応答しない外部 API やスキャンが 1 件あるだけでドレインが終わらなくなり、順番を待つほかの組織のスキャンまで止まる、という事態を防ぐため、次の 3 層で時間を区切る（理由は [ADR 040](../adr/040-scan-job-time-limit.md)）。

| 層 | 上限 | 超えたとき |
| --- | --- | --- |
| 外部 API へのリクエスト 1 回（`fetch` で直接呼ぶ Cloudflare / Anthropic / OpenAI / Devin） | 30 秒（`EXTERNAL_API_TIMEOUT_MS`） | そのリクエストを失敗にする。以降は通常の取得の失敗と同じ扱い（取得の対象に応じて、スキャン全体の失敗または一部失敗として記録し、取得できなかった範囲の既存データはアーカイブしない） |
| ジョブ 1 件（scanner 側） | 25 分（`SCAN_JOB_TIMEOUT_SECONDS`） | scanner がジョブを失敗（再試行の対象）にし、`scan_logs` を `failed`（エラーの内容は「制限時間（25 分）を超えたため打ち切りました」）に更新する。そのドレインは続きを取得せずに `drained=false`・`timedOut` 1 以上で返し、scanner はプロセスを再起動する |
| ジョブ 1 件（キュー側の expire） | 30 分（`SCAN_JOB_EXPIRE_SECONDS`） | pg-boss が失敗（再試行の対象）にする。scanner が落ちてジョブが `active` のまま残った場合の保険 |

- **scanner 側の上限を expire より短くする理由**: expire が先に発火すると、scanner が後から同じジョブを `fail` して二重に失敗させ、再試行の回数を余分に使うため
- **打ち切った後に再起動する理由**: Promise はキャンセルできず、打ち切ったスキャンの処理（応答待ちの接続と、その後の DB への書き込み）はプロセスの中に残る。同じプロセスで再試行を始めると、同じインテグレーションのスキャンが二重に走りうるため、プロセスごと終了して確実に止める。失敗にしたジョブは、次の呼び出しで起動した新しいプロセスが、キューの再試行として実行する
- **再起動の手順**: 打ち切ったドレインの応答を返した後、新しい呼び出しの受け付けをやめ、処理中の呼び出し（`/notify/daily`・`/sync/issues`）が終わるのを最長 5 分待ってから、終了コード 1 で終了する。待つ間、新しいドレインは始めない。待たずに終了すると、呼び出し元は呼び直さないため、その日の通知が一部の組織に届かない
- **バッチ内のほかのジョブ**: 成否はジョブごとに、終わった時点で `complete` / `fail` する（バッチ全体の決着を待ってから記録すると、応答しないジョブを待つ間に、完了済みのジョブまで expire して再実行される）。打ち切った時点で順番を待っていたジョブ（同じインテグレーションの 2 件目）は、始めずに `fail` で再試行へ回す。実行していなくても、再試行の回数を 1 回使う
- **SDK 経由の呼び出し**（GitHub / AWS / Google Cloud / 1Password）には、リクエスト単位の上限を設けていない。ジョブ単位の上限が最後の歯止めになる
- **GitHub のレート制限**: 解除までの待ち時間が 60 秒（`MAX_RATE_LIMIT_WAIT_SECONDS`）以内のときだけ、待って再試行する。それより長い場合（primary rate limit は最長 1 時間）は待たずに失敗として返し、スキャンを待たせ続けない
- **既知の制約**:
  - 25 分を超えるスキャンは、外部サービスが正常に応答していても失敗になる
  - 打ち切りからプロセスの終了までの間（通常は数秒、処理中の呼び出しがあれば最長 5 分）は、打ち切ったスキャンの処理が動き続ける。この間に取得が終わって保存のトランザクションがコミットされると、スキャン履歴は `failed` のまま台帳だけが更新される（内容は完走したスキャンの結果で、再試行で履歴も追いつく）
  - 再起動の間に届いた呼び出しは失敗する。日次の呼び出し（`/enqueue/daily`・`/notify/daily`）と重なると、その日の分は実行されない

## 5. デプロイ形態の変更

| リソース | 当初（Job） | 第1版（常駐 worker） | **現行（呼び出し駆動ドレイン）** |
| --- | --- | --- | --- |
| `seiton-scanner-staging` | Cloud Run **Job**（手動実行のみ） | Cloud Run Service（常駐 worker、ingress なし、min/max=1、CPU always allocated） | Cloud Run **Service**（**min=0 / max=1**、`cpu_idle=true`、ingress=ALL + IAM 制限） |
| Cloud Scheduler | （未構築） | 不要（pg-boss の cron が代替） | **必須**（heartbeat `*/2` → `/drain`、日次 `0 2` JST → `/enqueue/daily`） |
| Pub/Sub | （未構築） | 不要 | 不要 |

- Terraform（`sota1235_terraform` の `terraform/google/seiton-staging/`）: `google_cloud_run_v2_service.seiton_scanner_worker` と `google_cloud_scheduler_job.tf`（heartbeat / daily の 2 本＋専用 SA＋`run.invoker`）で構成する
- `deploy-staging.yml`（`sota1235/seiton-deployer`）: scanner のデプロイは `gcloud run deploy`（Service）
- **ingress**: Cloud Scheduler は内部トラフィック扱いにならず internal-only の Cloud Run へ到達できないため `INGRESS_TRAFFIC_ALL`。未認証アクセスは許可せず、scheduler SA の OIDC トークン（`run.invoker`）でのみ起動できる
- **コスト**: min=0 のため待機中の課金が発生しない（常駐構成では月約 $47 かかっていた）。実スキャン秒数のみ課金される

## 6. 段階的な実装計画（完了）

1. **Step 1: キュー基盤** — `packages/queue` 新設（pg-boss ラッパー + `ScanQueue` インターフェース + 単体テスト）。`scan_logs.status` に `queued` を追加
2. **Step 2: worker 化** — `jobs/scanner` に worker エントリポイントと `/healthz` を追加。ローカルは `pnpm dev` で worker も起動
3. **Step 3: API 非同期化** — スキャン API を enqueue + 202 に変更。UI のポーリング追随。E2E テスト修正
4. **Step 4: 定期実行** — 全テナント列挙ハンドラ（当初は `scan-schedule` の cron 登録。現在は Cloud Scheduler → `/enqueue/daily`。§7 参照）
5. **Step 5: インフラ** — Terraform で Job → Service 化、deploy-staging.yml 修正、staging で動作確認

Step 1〜4 は本リポジトリのみで完結し、ローカルで検証できる。Step 5 のみ `sota1235_terraform` の変更を伴う。

## 7. 改訂: 常駐 worker → 呼び出し駆動ドレイン（min=0）

第1版では scanner を常駐 worker（min=1・CPU always allocated）とし、pg-boss 内蔵 cron で日次実行していた。しかし**待機中も 24 時間課金され続ける**ため（staging で月約 $47）、以下のとおり改訂した（理由は [ADR 009](../adr/009-on-demand-scan-drain.md)）。

**変更点**

- `ScanWorker` から `onScanJob()` / `onScheduledScanTick()` / `registerDailyScanSchedule()` を廃止し、**`drainScanQueue()`**（`fetch` → 処理 → `complete`/`fail` をキューが空になるまで繰り返す）に一本化
- scanner は HTTP サーバーとなり、`POST /drain`・`POST /enqueue/daily`・`GET /healthz` を提供する。常駐ポーリングはしない
- pg-boss の `schedule` は常に無効（`schedule: false`）。`scan-schedule` キューと `DAILY_SCAN_CRON` 等の定数は削除
- Cloud Run は `min=0` / `max=1` / `cpu_idle=true`

**なぜ Cloud Scheduler が必須になったか**

min=0 の Cloud Run は**リクエスト処理中しか CPU とインスタンスの生存を保証しない**。そのため「DB をポーリングし続ける常駐プロセス」も「プロセス内 cron」も維持できない。§2.1 で掲げた「マネージドサービスに依存しない」原則は、ここでのみ緩めている。ただし:

- キュー本体は pg-boss（PostgreSQL）のままで、ローカル開発は docker compose のみで動く（エミュレータ不要）
- Cloud Scheduler は「HTTP を叩くだけ」の薄いトリガーであり、他クラウドでは EventBridge / cron 等に差し替え可能（§2.3 の規律 4 に沿う）

**多重実行の防止**: Cloud Run の `max-instances=1` と、worker 内の in-process ガード（`draining` フラグ）で「同時に走るドレインは常に 1 本」を保証する。ジョブ単位の重複は従来どおり `SKIP LOCKED` と `singletonKey` が担う。`singletonKey` が効くのはキュー待ちだけなので、再試行待ちのジョブと手動で実行したジョブは同じバッチに入りうる。同じインテグレーションのジョブは、バッチ内でも順番に処理する。

**運用上の注意**: 1 回のドレインの時間上限（`SCANNER_DRAIN_MAX_SECONDS`、既定 300 秒。ドレイン中に届いた呼び出しによる流し直しを含む）は、Cloud Scheduler の heartbeat の `attempt_deadline`（320 秒）より短くすること。超過分は `drained=false` で返し、次の heartbeat が継続する。この上限は次のジョブを取得する前に判定し、実行中のジョブは打ち切らない（ジョブ単位の上限は §4.6）。正の数値以外（数値でない文字列・0 以下）が設定されている場合は、警告を出して既定値を使う（そのまま使うと、上限が効かなくなる・何も処理せずに毎回終了する、のどちらかになるため）。

## 8. 他のジョブへの展開

ほかの非同期ジョブを足すときも、Pub/Sub ではなく同じ pg-boss のキューを使う。
