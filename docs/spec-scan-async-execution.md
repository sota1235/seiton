# スキャン非同期実行・定期実行アーキテクチャ仕様

## 1. 背景と課題

### 1.1 現状の実装

- Web UI の「スキャン実行」（`POST /api/integrations/:id/scan`）は、**web サービスのプロセス内で `@seiton/scanner` の `runScan` を直接 import して同期実行**している
- scanner の Cloud Run Job（`seiton-scanner-staging`）は存在するが、起動手段は手動の `gcloud run jobs execute` のみで、**定期実行（Cloud Scheduler）は未構築**
- `docs/spec-jobs.md` に記載されている Pub/Sub トリガー・Cloud Scheduler トリガーはいずれも未実装（Pub/Sub 関連コードはリポジトリに存在しない）

### 1.2 同期実行の問題点

| 問題 | 内容 |
| --- | --- |
| リクエストタイムアウト | スキャンは対象が増えると数分かかる。Cloud Run のリクエストタイムアウトや LB のタイムアウトで途中終了するリスクがある |
| スケールインで中断 | web サービスのインスタンスがスケールインすると実行中のスキャンが失われる |
| 環境変数の二重管理 | scanner の実行環境設定（例: `SCANNER_AWS_CREDENTIAL_SOURCE`）を web にも設定する必要があり、片方だけ設定して失敗する事故が実際に起きている（`spec-jobs.md` §2.3 の注意書き） |
| リソース競合 | 重いスキャンが web の CPU/メモリを奪い、UI のレスポンスに影響する |
| 多重実行 | 「スキャン実行」を連打すると同じインテグレーションのスキャンが並走する |

### 1.3 要件

1. **Web からのスキャン実行を非同期化する** — API はキューへの投入だけを行い即座に返す。実行は scanner 側のプロセスが担う
2. **定期実行を実現する** — 全テナント・全インテグレーションを毎日自動スキャンする
3. **Google Cloud に過度に依存しない** — Pub/Sub・Cloud Scheduler・Cloud Tasks 等のマネージドサービスを必須にしない。ローカル開発・他クラウド・セルフホストでも同じ仕組みが動くこと

## 2. アーキテクチャ選定

### 2.1 検討した選択肢

| 案 | 概要 | 可搬性 | ローカル開発 | 追加インフラ | 評価 |
| --- | --- | --- | --- | --- | --- |
| **A. PostgreSQL キュー（採用）** | 既存の PostgreSQL をジョブキューとして使い、scanner を常駐ワーカー化。スケジュールも DB 内 cron で管理 | ◎ Postgres が動けばどこでも | ◎ docker compose のまま | なし | **採用** |
| B. Cloud Pub/Sub + Eventarc | 仕様書の当初案。Pub/Sub push で Cloud Run を起動 | × GCP ロックイン | △ エミュレータが必要 | Pub/Sub, Eventarc | 不採用 |
| C. Cloud Tasks + Cloud Scheduler | HTTP タスクキュー | × GCP ロックイン | × エミュレータが貧弱 | Cloud Tasks, Scheduler | 不採用 |
| D. Redis + BullMQ | Redis ベースのジョブキュー | ○ Redis が動けば可搬 | △ Redis コンテナ追加 | Memorystore（有料）等 | 不採用 |

**案 A を採用する。** 理由:

- PostgreSQL は本プロダクトの必須依存であり、**新しいインフラコンポーネントを一切追加しない**。ローカル開発は現行の docker compose のまま、E2E テストもそのまま動く
- `FOR UPDATE SKIP LOCKED` によるジョブ取得は PostgreSQL の標準機能で、本プロダクトの規模（テナントあたり数十インテグレーション、スキャン頻度は日次＋手動）に対して十分すぎるスループットを持つ
- キューとアプリデータが同一 DB になるため、**ジョブ投入と業務データ更新を同一トランザクションで行える**（Pub/Sub では不可能な整合性保証）
- GCP 依存が「コンテナを動かす場所」だけに縮退する。AWS ECS・Kubernetes・VPS への移行時もコード変更が不要

### 2.2 キューライブラリ: pg-boss

自前実装ではなく **[pg-boss](https://github.com/timgit/pg-boss)**（MIT ライセンス）を採用する。

- `SKIP LOCKED` ベースのジョブ取得・リトライ（指数バックオフ）・アーカイブを備えた実績あるライブラリ
- **cron スケジュール機能を内蔵**（`schedule()`。タイムゾーン指定可）。ワーカーが複数インスタンスでも発火は 1 回に収束するため、**Cloud Scheduler が不要になる**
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
2. **インターフェースはドメインの語彙で切る** — `send()` / `work()` のような汎用キュー API を模倣せず、`enqueueScan()` / `onScanJob()` / `registerDailyScanSchedule()` のように本製品がキューに求める操作だけを狭く定義する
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
                                 │  scanner worker       │
                                 │  (常駐プロセス)        │
                                 │  ├─ work('scan')      │──▶ GitHub / GCP / AWS / Cloudflare
                                 │  └─ schedule(毎日2:00) │──▶ 全テナント分の scan を enqueue
                                 └──────────────────────┘
```

- **web**: スキャン API はジョブ投入のみ。`@seiton/scanner` への依存を撤去する
- **scanner worker**: Cloud Run **Job から常駐 Service（内部向け・ingress なし）に変更**。pg-boss の `work()` でジョブを購読し、`runScan` を実行する
- **スケジューラ**: scanner worker 起動時に pg-boss の `schedule()` で日次スケジュールを登録。発火時に全テナントの全インテグレーションを列挙し、1 インテグレーション = 1 ジョブとして投入する

## 4. 詳細設計

### 4.1 ジョブ定義

| 項目 | 値 |
| --- | --- |
| キュー名 | `scan` |
| ペイロード | `{ integrationId, organizationId, trigger: 'manual' \| 'scheduled', scanLogId }` |
| singletonKey | `integrationId`（キュー待ち中の同一インテグレーションの重複投入を防ぐ） |
| リトライ | 2 回、指数バックオフ。スキャンは差分同期のため再実行安全（冪等） |
| タイムアウト（expireIn） | 30 分 |

スケジュール用に第 2 のキュー `scan-schedule` を定義し、cron（`0 2 * * *`、`Asia/Tokyo`）で発火。ハンドラは全テナント・全インテグレーションを列挙して `scan` キューへ投入するだけの軽いジョブとする。

### 4.2 scan_logs のライフサイクル変更

`queued` ステータスを追加し、**ジョブ投入時点で scan_logs 行を作成**する。UI は既存の scan_logs 参照だけで「待機中 → 実行中 → 完了/失敗」を表示できる。

| 状態 | 誰がいつ書くか |
| --- | --- |
| `queued` | web（またはスケジューラ）がジョブ投入と同時に INSERT |
| `running` | worker がジョブ取得時に UPDATE |
| `success` / `failed` | worker がスキャン完了時に UPDATE（現行どおり） |

- ジョブ投入と `queued` 行の INSERT は**同一トランザクション**で行う（案 A の利点。キューだけ入って行がない/行だけあってキューにない、という不整合が起きない）
- 最終リトライも失敗した場合とジョブ expire 時は pg-boss の失敗フックで `failed` に更新する（`queued`/`running` のまま宙に浮かせない）

### 4.3 API の変更

`POST /api/integrations/:id/scan`

- **変更前**: `runScan` を同期実行し、完了後に `{ ok: true }` / 500
- **変更後**: `enqueueScan` を呼び **202 Accepted** + `{ scanLogId }` を返す。既に同一インテグレーションのジョブが `queued`/`running` の場合は 409 Conflict（UI は「実行中です」を表示）
- Route Handler から `@seiton/scanner` の import を撤去（web のバンドル・環境変数要件から scanner 由来のものが消える）

UI（Integrations 画面）は実行結果の同期待ちをやめ、scan_logs のポーリング（既存の一覧取得）で状態を反映する。

### 4.4 scanner worker

- エントリポイントを `src/index.ts`（単発 CLI）と分けて `src/worker.ts` を新設
  - `work('scan')`: ペイロードの `scanLogId` を `running` に更新して `runScan` を実行
  - `work('scan-schedule')`: 全テナント列挙 → `scan` キューへ投入
  - `schedule('scan-schedule', '0 2 * * *', { tz: 'Asia/Tokyo' })` を起動時に冪等登録
- 単発 CLI（`INTEGRATION_ID`/`ORGANIZATION_ID` 環境変数）は障害調査用にそのまま残す
- グレースフルシャットダウン: SIGTERM で新規ジョブ取得を止め、実行中ジョブの完了を待つ（Cloud Run のシャットダウン猶予 10 秒では完了しない場合があるが、expire → リトライで自己回復する）

### 4.5 同時実行制御

- worker のジョブ並列度（`batchSize`）は 2〜3 程度から開始（外部 API のレート制限が実質の上限）
- worker を複数インスタンスにしても SKIP LOCKED により同一ジョブの二重実行は起きない。当面は 1 インスタンスで十分

## 5. デプロイ形態の変更

| リソース | 変更前 | 変更後 |
| --- | --- | --- |
| `seiton-scanner-staging` | Cloud Run **Job**（手動実行のみ） | Cloud Run **Service**（常駐 worker、ingress なし、min/max instances = 1、CPU always allocated） |
| Cloud Scheduler | （未構築・構築予定だった） | **不要**（pg-boss の cron が代替） |
| Pub/Sub | （未構築・構築予定だった） | **不要** |

- Terraform（`sota1235_terraform` の `terraform/google/seiton-staging/`）: `google_cloud_run_v2_job.seiton_scanner` を `google_cloud_run_v2_service` に置き換える。ヘルスチェック用に軽量な HTTP リスナー（`/healthz`）を worker に持たせる（Cloud Run Service はポート待ち受けが必須のため）
- `deploy-staging.yml`: scanner のデプロイを `gcloud run jobs deploy` から `gcloud run services update` に変更
- **常駐化のコスト**: min-instances=1 の常時稼働コストが発生する。staging では最小構成（512Mi/1vCPU 程度）とする。これが「サーバーレスの Job + マネージドキュー」を捨てて可搬性を取ることの対価であり、許容する

## 6. 段階的な実装計画

1. **Step 1: キュー基盤** — `packages/queue` 新設（pg-boss ラッパー + `ScanQueue` インターフェース + 単体テスト）。`scan_logs.status` に `queued` を追加
2. **Step 2: worker 化** — `jobs/scanner` に worker エントリポイントと `/healthz` を追加。ローカルは `pnpm dev` で worker も起動
3. **Step 3: API 非同期化** — スキャン API を enqueue + 202 に変更。UI のポーリング追随。E2E テスト修正
4. **Step 4: 定期実行** — `scan-schedule` の cron 登録と全テナント列挙ハンドラ
5. **Step 5: インフラ** — Terraform で Job → Service 化、deploy-staging.yml 修正、staging で動作確認

Step 1〜4 は本リポジトリのみで完結し、ローカルで検証できる。Step 5 のみ `sota1235_terraform` の変更を伴う。

## 7. 既存ドキュメントへの影響

- `docs/spec-jobs.md` §2.2（Cloud Scheduler / Pub/Sub トリガー）は本仕様で**置き換える**。実装完了時に spec-jobs.md 側を更新すること
- `docs/spec-jobs.md` §2.3 の「AWS 環境変数を web にも設定」の注意書きは、web から scanner 依存が消えるため**不要になる**（worker 側のみでよい）
- `CLAUDE.md` / `docs/TECH_SPEC.md` の Pub/Sub トピック表のうち `nhi-detected` 等、**将来の risk-assessment-job 連携も同じ pg-boss キューで実現できる**（`nhi-detected` トピック → `risk-assessment` キュー）。risk-assessment-job 実装時に本方式へ揃えることを推奨する（そうすれば Pub/Sub 依存は完全にゼロになる）
