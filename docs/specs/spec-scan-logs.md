# 仕様書: スキャン実行ログの閲覧機能

> ステータス: 実装済み（マイグレーション: `0021_scan_logs_viewer.sql`）— 論点はレビューで決定済み（§9）
> 最終更新: 2026-08-22

## 1. 背景と目的

### 現状の問題

スキャン実行の記録テーブル `scan_logs` は既に存在し、`runScan()`（`jobs/scanner/src/index.ts`）が
実行ごとに 1 行を記録している（status / 件数 / エラーメッセージ / 開始・終了時刻）。
しかし現状は**この記録を閲覧する手段が UI にも API にも存在しない**。

- （導入前）インテグレーション一覧に出るのは「最終スキャン日時」と `integrations.last_error` のみ。
  過去の実行履歴・件数の推移・失敗の履歴は見えない
- **部分的な失敗が DB に残らない** — GCP スキャンのプロジェクト単位の取得失敗や、
  権限エラーによる Location タイプのスキップ等は `console.warn` にしか出力されない。
  `scan_logs.status` は `success` のまま件数だけが欠落し、原因を知るには Cloud Run の
  ログを `gcloud logging read` で漁るしかない（`docs/specs/spec-jobs.md` §2.6 に案内がある状態）。
  利用者（組織の admin）はそもそも Cloud Run にアクセスできない
- スキャン実行中にプロセスが落ちると `status = 'running'` の行が残り続け、区別できない

### 目的

- Web UI からインテグレーションごとのスキャン実行履歴（いつ・誰が・結果・件数・所要時間）を確認できるようにする
- 失敗理由・警告（部分失敗の内訳）を DB に永続化し、**Cloud Run のログを見ずに**利用者が
  セルフサービスで原因を確認できるようにする

### 非目標

- スキャナの生ログ（`console.log` 全出力）の転送・全文検索
- 実行中スキャンの進捗のリアルタイム表示（ポーリング・ストリーミング）
- スキャン失敗の Slack 通知（別途検討）
- risk-assessment 等、scanner 以外のジョブの実行ログ（テーブル設計上の拡張余地は残す）

---

## 2. 概要

```
runScan()
  │ 開始時: scan_logs INSERT (status='running')
  │ 実行中: ScanLogCollector に warn/error/info を蓄積（console 出力と併走）
  ▼
完了時（成功/失敗とも）:
  ├─ scan_logs UPDATE（status = success | partial | failed）
  └─ scan_log_entries に一括 INSERT（最大 200 件/スキャン）

Web UI
  /integrations 一覧の行 ──▶ /integrations/[id]（詳細）──「スキャン履歴」タブ──▶ /integrations/[id]/scan-logs
                                              ├─ 一覧（履歴 + サマリ件数 + ステータス）
                                              └─ 行の展開で詳細（エラー全文 + entries）
```

- 既存の `scan_logs` を実行サマリとして活かし、明細として **`scan_log_entries`** テーブルを新設する
- `scan_logs.status` に **`partial`**（成功したが警告あり）を実際に使い始める
  （`docs/specs/spec-database.md` には既に記載があるが未使用だった）
- 閲覧はダイアログではなく**専用ページ**とする。履歴一覧 + 明細の情報量がカード内ダイアログに
  収まらないこと、URL で特定インテグレーションの履歴を共有できること、E2E テストの安定性が理由

---

## 3. DB 設計

### 3.1 `scan_logs` の変更

```sql
ALTER TABLE scan_logs ADD COLUMN trigger      TEXT;   -- 'manual' | 'scheduled'（NULL = 記録開始前の旧データ）
ALTER TABLE scan_logs ADD COLUMN triggered_by TEXT REFERENCES users(id);  -- 手動実行したユーザー。scheduled は NULL
ALTER TABLE scan_logs ADD COLUMN summary      JSONB;  -- リソース種別ごとの内訳（ScanSummaryItem[]。NULL = 旧データ）

CREATE INDEX idx_scan_logs_org_integration_started
  ON scan_logs (organization_id, integration_id, started_at DESC);
```

- Drizzle 上は `trigger: varchar('trigger', { length: 50 })` / `triggeredBy: varchar('triggered_by', { length: 36 })`
- `status` の値を次のとおり定義し直す:

| status | 意味 |
|---|---|
| `running` | 実行中（開始時に INSERT） |
| `success` | 成功（警告なし） |
| `partial` | 完了したが警告あり（プロジェクト単位の取得失敗・スキップ等） |
| `failed` | 失敗（例外で中断。`error_message` あり） |
| `interrupted` | `running` のままプロセスが終了した（後述の回収処理で遷移） |

**`running` の回収**: `runScan()` の開始時に、同一インテグレーションの
`status = 'running'` かつ `started_at` が 1 時間より古い行を `interrupted` に更新する。
UI 側でも `running` かつ開始から 1 時間超は「中断」として表示する（回収処理が走る前でも正しく見せるため）。

### 3.2 `scan_log_entries`（新設）

スキャン 1 回の中で起きた警告・エラー・主要イベントの明細。現在 `console.warn` / `console.error`
にしか出ていない情報の永続化先。

```sql
CREATE TABLE scan_log_entries (
  id              TEXT PRIMARY KEY,                          -- cuid2
  organization_id TEXT NOT NULL REFERENCES organizations(id),
  scan_log_id     TEXT NOT NULL REFERENCES scan_logs(id) ON DELETE CASCADE,
  sequence        INT  NOT NULL,                             -- スキャン内の発生順
  level           TEXT NOT NULL,                             -- 'info' | 'warn' | 'error'
  message         TEXT NOT NULL,                             -- 最大 2000 文字（varchar(2000)）
  context         JSONB,                                     -- 構造化情報（projectId / repo / api 等）
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_scan_log_entries_log ON scan_log_entries (scan_log_id, sequence);
```

- `level` の使い分け:
  - `info`: 主要マイルストーンのみ（例: 「対象プロジェクト 12 件を検出」「Secret 34 件・SA キー 5 件を検出」）。
    逐次の進捗は記録しない
  - `warn`: 続行した部分失敗（例: 「プロジェクト X の Secret Manager 取得に失敗（PERMISSION_DENIED）。
    このプロジェクトは削除判定から除外」「Location タイプ Y を解決できずスキップ」）
  - `error`: スキャンを失敗させた原因
- **上限**: 1 スキャンあたり最大 200 件。超過した場合は末尾を切り詰め、最後に
  `info`「ほか N 件のログは記録されませんでした」を 1 件だけ追加する
  （通知は記録の切り詰めを伝えるメタ情報でありスキャン自体の警告ではないため warn にしない）。
  上限到達後に発生した `error`（失敗原因）は切り詰めの対象にせず退避して必ず記録する
- `message` には秘密情報（キー本体等）を含めないこと。既存の console 出力と同じ制約

### 3.3 保持期間

- スキャン正常終了処理の最後に、**同一インテグレーションの 90 日より古い `scan_logs` を削除**する
  （entries は `ON DELETE CASCADE`）。専用の定期バッチを持たず、スキャン実行を掃除の契機とする
- 保持期間はユーザー向けドキュメント（§7）に明記する
- 複数テーブルに跨る削除ではないが、`scan_logs` の完了 UPDATE とは独立したクエリとして実行し、
  掃除の失敗がスキャン結果の記録を巻き戻さないようにする

---

## 4. スキャナ側の変更（`jobs/scanner`）

### 4.1 ScanLogCollector

`runScan()` がスキャンごとに collector を生成し、`scanGitHubIntegration` /
`scanGCPIntegration` / `scanAWSIntegration` に引数として渡す。

```typescript
interface ScanLogCollector {
  info(message: string, context?: Record<string, unknown>): void
  warn(message: string, context?: Record<string, unknown>): void
  error(message: string, context?: Record<string, unknown>): void
  hasWarnings(): boolean
  drain(): ScanLogEntryInput[]   // sequence 採番済み・上限 200 件に切り詰め済み
}
```

- 既存の `console.warn` / `console.error` 呼び出し箇所（`gcp.ts` のプロジェクト単位失敗、
  `github.ts` / `gcp.ts` / `aws.ts` の Location タイプ解決失敗・サービス未アクティベートのスキップ）で
  collector にも積む。**console 出力は従来どおり残す**（Cloud Run 側の運用ログとしての役割は変わらない）
- fetch 層（`github-fetch.ts` / `gcp-fetch.ts`）で握りつぶして続行する取得失敗
  （リポジトリ一覧・per-repo の Secrets / Deploy Key・SA / SA キー / API キー等）は、
  `logScannerError(context, err, collector?)` 経由で warn として記録する。
  これらは「取得できなかっただけ」を「消えた」と誤認させないための最重要の警告
- collector はメモリ上に蓄積し、スキャン終了時（成功・失敗の両方）に
  `scan_log_entries` へ一括 INSERT する。entries は明細の補足情報のため、INSERT は
  `scan_logs` の完了 UPDATE（トランザクション）の**外で best-effort に行う**。
  entries の記録失敗で完走したスキャンが `failed` に巻き戻ることを避ける
- `scan_logs.error_message` / `integrations.last_error` へ書くエラーメッセージは
  カラム上限（`SCAN_LOG_MESSAGE_MAX_LENGTH` = 2000）で切り詰めてから書き込む

### 4.2 ステータス決定

- 例外なく完走 かつ `hasWarnings() === false` → `success`
- 例外なく完走 かつ warn あり → `partial`
- 例外で中断 → `failed`（従来どおり `error_message` を記録。`integrations.error_count` 加算も従来どおり）
- `partial` は `integrations.last_scanned_at` を更新する（スキャン自体は完了しているため）

### 4.3 呼び出し元の変更

- `POST /api/integrations/:id/scan`（Route Handler）が `runScan()` に
  `{ trigger: 'manual', triggeredBy: userId }` を渡せるよう、`runScan` のシグネチャに
  オプション引数を追加する。CLI エントリポイント（Cloud Run Jobs）からは `{ trigger: 'scheduled' }`

---

## 5. API 設計（`apps/web`）

| メソッド | パス | 内容 |
|---|---|---|
| `GET` | `/api/integrations/:id/scan-logs` | スキャン履歴一覧（entries は含まない） |
| `GET` | `/api/integrations/:id/scan-logs/:logId` | 1 実行の詳細（entries 含む） |

### 5.1 一覧

- クエリパラメータ: `limit`（デフォルト 20・最大 50）、`cursor`（`started_at` + `id` のカーソル）
- レスポンス: `{ items: ScanLogSummary[], nextCursor: string | null }`
  - `ScanLogSummary`: id / status / trigger / triggeredByName（users JOIN） /
    locationsFound / locationsNew / locationsUpdated / locationsDeleted /
    errorMessage / startedAt / finishedAt
- 並び順は `started_at DESC`

### 5.2 詳細

- 一覧のフィールドに加えて `entries: { sequence, level, message, context, createdAt }[]`（`sequence ASC`）

### 5.3 認可・実装ルール

- **閲覧は組織の admin のみ**とする。`packages/shared/src/authorization.ts` に action
  `view_scan_logs` を追加し、admin の permission セットに `integration:view_scan_logs` を登録する
  （member には付与しない）。一覧・詳細の両 Route Handler で
  `requirePermission(authCtx, 'integration', 'view_scan_logs')` を通し、加えて全クエリに
  `organization_id` を付与する
- DB 読み取りはサービス層 `packages/db/src/services/scan-log-service.ts` に集約する
  （collector の書き込み関数もここに置き、scanner から利用する）
- 存在しない/他組織の `integrationId`・`logId` は 404

---

## 6. UI 設計（`apps/web`）

### 6.1 導線

- インテグレーション詳細ページ（`/integrations/[id]`）に「**スキャン履歴**」タブを置く（当初はカードのボタンだったが、一覧の行化に伴い詳細ページのタブへ移した）。
  `can('integration', 'view_scan_logs')` が真（= admin）の場合のみ表示する
- 一覧の行には最新の実行の日時を出し、成功以外のときだけステータスバッジを添える
- 詳細ヘッダーの「最終スキャン: ...」表示を最新スキャンのステータス付きに拡張する
  （例: `最終スキャン: 2026-08-22 10:00（一部失敗）`）。最新の実行が完走していない
  （失敗・実行中・中断）場合は、データの鮮度を示す「最終スキャン」（最後に完走した日時）を
  残したまま `最新の実行: ...（失敗）` を併記する。この表示自体は従来どおり全員に見せる。
  admin には failed / partial のときスキャン履歴ページへのリンクとして機能させ、
  既存の `lastError` インライン表示は履歴ページへ誘導する形に置き換える
  （member には従来どおり `lastError` のインライン表示を残す）
- スキャン履歴ページはサーバーコンポーネント側でも権限をチェックし、
  admin 以外のアクセスは `/integrations` へリダイレクトする

### 6.2 スキャン履歴ページ（`/integrations/[id]/scan-logs`）

- ヘッダ: インテグレーション表示名 + 種別、`/integrations` への戻りリンク
- 一覧テーブル（1 行 = 1 実行）:

| カラム | 内容 |
|---|---|
| 実行日時 | `started_at`（ja-JP ロケール） |
| ステータス | バッジ表示（下記） |
| 所要時間 | `finished_at - started_at`（実行中・中断は `-`） |
| 検出 / 新規 / 更新 / 削除 | サマリ件数 |
| 実行 | `手動（ユーザー名）` または `スケジュール` |

- ステータス: `success` は文字だけで「成功」。それ以外はバッジで、`partial` = 黄「一部失敗」 / `failed` = 赤「失敗」 /
  `running` = 青「実行中」 / `interrupted`（および開始 1 時間超の `running`） = 灰「中断」
- 行をクリックすると詳細を表示:
  - `failed` の場合は `error_message` 全文
  - `summary`（リソース種別ごとの内訳）があれば表として表示する。列は
    検出 / 新規 / 更新 / 削除 / Credential 作成で、リソースに該当しない列は `-`。
    種別キーと表示名は `@seiton/shared` の `ScanSummaryItem` /
    `SCAN_SUMMARY_RESOURCE_LABELS` に集約する
  - `scan_log_entries` を発生順に表示（level に応じたアイコン/色、`context` は補足表示）
  - entries は展開時に詳細 API から遅延取得する（summary は一覧 API に含まれる）
- ページング: 「さらに表示する」ボタンでカーソル継続読み込み（初期表示はサーバーコンポーネントで 20 件）
- 空状態: 「まだスキャンが実行されていません」

### 6.3 Storybook / テスト

- 一覧テーブル・詳細展開・ステータスバッジはクライアントコンポーネントとして切り出し、
  CSF3 のストーリーを併設（`Dashboard/Integrations/ScanLogs/...`）
- E2E: 前提データの `scan_logs` / `scan_log_entries` は外部サービスに依存せず作成する必要が
  あるため、`e2e/helpers.ts` に DB 直接 INSERT のヘルパーを追加する（global-setup と同じ接続情報を利用）。
  「履歴一覧が表示される」「失敗行を展開するとエラー内容が見える」を最低限カバーする

---

## 7. ドキュメント更新

この機能の実装 PR には以下を含める:

- ユーザー向けドキュメント `apps/web/content/docs/integrations/scan-logs.md` を新設
  （履歴の見方・各ステータスの意味・「一部失敗」時の対処・**閲覧できるのは管理者のみであること**・
  **履歴の保持期間が 90 日であること**）。ページからは `DocsLink` で誘導
- `CLAUDE.md` の「コードとドキュメントの対応表」に行を追加
- `docs/specs/spec-database.md`（`scan_logs` の status 定義変更・`scan_log_entries` 追加）、
  `docs/specs/spec-web.md`（画面・API 追加）、`docs/specs/spec-jobs.md`（§2.6 の「Cloud Run ログで確認」の
  案内を「UI で確認できる。網羅的な生ログは Cloud Run」に更新）
- `pnpm db:erd` で `docs/erd.svg` を再生成

---

## 8. 実装ステップ（案）

1. **DB**: `scan_log_entries` テーブル追加・`scan_logs` へのカラム/インデックス追加のマイグレーション、
   `scan-log-service.ts`（読み取り・entries 書き込み・保持期間掃除・running 回収）
2. **スキャナ**: `ScanLogCollector` 導入、各 scan 関数への引き回し、`partial` / `interrupted` 判定、
   `trigger` / `triggered_by` の記録
3. **API**: 一覧・詳細 Route Handler + 単体テスト
4. **UI**: スキャン履歴ページ・カード導線・Storybook・E2E
5. **ドキュメント**: §7 一式

1〜2 と 3〜4 は別 PR に分割可能（テーブルと記録を先に入れておくとログが溜まり始める）。

---

## 9. 論点と決定事項（レビュー済み）

1. **保持期間**: 90 日で決定。ユーザー向けドキュメントに明記する（§3.3・§7）
2. **閲覧権限**: 組織の **admin のみ**で決定。permission action `integration:view_scan_logs` を
   新設して制御する（§5.3・§6.1）
3. 詳細ページ上の `lastError` インライン表示は、admin に対しては履歴ページへの誘導に置き換える。
   member には従来どおり残す（§6.1）。既存 E2E・ドキュメントが `last_error` 表示に依存して
   いれば追随すること
