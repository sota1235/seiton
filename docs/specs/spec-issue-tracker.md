# 仕様書: 外部の Issue との連携

> ステータス: **未実装**（§9 の手順 1 のみ完了）
> 最終更新: 2026-12-27

Task 画面の要対応タスクから外部の Issue を作り、状態を同期する。最初の対象は GitHub Issues で、Jira は後から足す。この設計にした理由と採用しなかった案は [ADR 021](../adr/021-issue-tracker-sync.md) を参照。

## 1. 用語

| 用語 | 意味 |
|---|---|
| 対象 | Issue を作る Credential または Location |
| 紐付け | 対象と Issue の対応（`issue_links` の 1 行） |
| 解消 | 対象に、§2 で数えるタスクが 1 件もなくなった状態 |

## 2. 対象にするタスク

| タスクの種別 | Issue の作成 | 解消の判定に数える |
|---|---|---|
| `note_unattached` | できない | 数えない |
| それ以外 | できる | 数える |

`note_unattached` は台帳の整理であり、鍵への対応が終わっても残りうるため除く。

判定には `packages/db/src/services/task-service.ts` を使い、Task 画面と条件を分けない。

## 3. 同期の決まり

| 方向 | きっかけ | 動作 |
|---|---|---|
| seiton → Issue | 「Issue を作成」を押した | Issue を作り、紐付ける |
| seiton → Issue | 解消した（Issue は未完了） | `completed` で閉じ、解消した旨をコメントする |
| seiton → Issue | 解消した（Issue は完了済み） | Issue には何もしない。紐付けを解消済みにする |
| Issue → seiton | 状態・担当者が変わった | 紐付けに保存し、Task の行に出す |
| Issue → seiton | 完了したが、解消していない | タスクは残し、「Issue 完了・未解消」と出す。Issue は開き直さない |
| Issue → seiton | Issue が見つからない（削除・権限なし） | 「Issue を確認できません」と出し、紐付けを外せるようにする |

- 解消した紐付けは同期の対象から外す。同じ対象が再び要対応になったら、新しい Issue を作れる
- タイトル・本文・コメントは同期しない。期限などの最新の情報は、本文のリンクから seiton で確かめる
- DB や GitHub からの取得に失敗したときは、解消・完了のどちらとも判定しない

## 4. データモデル

### `issue_links`（新設）

| 列 | 型 | 説明 |
|---|---|---|
| `id` | varchar(36) | 主キー |
| `organization_id` | varchar(36) | 組織 |
| `integration_id` | varchar(36) | Issue 用の接続。接続の行を削除したら一緒に消す |
| `subject_type` | varchar(50) | `credential` / `location` |
| `credential_id` / `location_id` | varchar(36) | 対象。削除されたら NULL にし、次の同期で解消として扱う |
| `status` | varchar(50) | `creating` / `open` / `closed` / `unavailable` |
| `external_id` | varchar(100) | Issue の番号 |
| `external_url` | varchar(2048) | Issue の URL |
| `external_assignee` | varchar(100) | 担当者の表示名（最初の 1 人） |
| `external_updated_at` | timestamptz | Issue の更新日時 |
| `resolved_at` | timestamptz | 解消した日時。NULL は同期中 |
| `last_synced_at` | timestamptz | 最後に取得できた日時 |
| `last_error` | varchar(2000) | 最後の失敗 |
| `created_by` | varchar(36) | 作成した人 |
| `created_at` / `updated_at` | timestamptz | |

`credential_id` と `location_id` のそれぞれに、`resolved_at IS NULL` を条件とする部分一意インデックスを張る。1 つの対象に同期中の Issue が 2 件できるのを DB で防ぐ。

### 接続

`integrations` に種別 `github_issues` を足し、`config` に作成先の `owner` と `repo` を持つ。最初は 1 組織に 1 つとする。

- 秘密鍵は credentials DB に保存し、ほかの連携と同じくインベントリに自動で登録する（[spec-integration-credential-self-management.md](spec-integration-credential-self-management.md)）
- 今の `integrations` はすべてスキャンの対象になる。スキャンする種別としない種別を型で分け、`listScanTargets` と手動スキャンから `github_issues` を外す

## 5. GitHub App

スキャン用とは別の App を用意し、作成先のリポジトリだけにインストールする。

| 権限 | アクセス | 用途 |
|---|---|---|
| Issues | Read and write | Issue の作成・取得・コメント・クローズ |
| Metadata | Read-only | リポジトリが公開されていないかの確認 |

## 6. Issue の作成

1. 対象が自分の組織のもので、§2 のタスクがあることを確かめる
2. リポジトリが公開されていないことを確かめる。**公開リポジトリ、または確かめられないときは作らない**。接続時だけでなく、作成のたびに確かめる
3. `issue_links` に `creating` の行を入れる
4. GitHub に Issue を作る
5. 番号と URL を保存し、`open` にする

GitHub で作成できたのに 5 が失敗すると、応答からは成否が分からない。本文に紐付けの ID を HTML コメントで埋めておき、次の同期で照合する。見つかれば引き取り、10 分たっても見つからなければ `creating` の行を消して作り直せるようにする。

**載せるもの**: Credential の名前か Location の識別子、サービスと種別、タスクの種別、期限、seiton へのリンク。

**載せないもの**: `identifier_hint`、`raw_metadata`、設定者のメールアドレス、メモ。

名前や識別子は外部から取り込んだ値なので、インラインコードとして書き、メンションや Markdown として解釈されないようにする。

## 7. 同期の実行

scanner に `POST /sync/issues` を足し、Cloud Scheduler から 5 分ごとに呼ぶ。呼び出しの認証は `/drain` と同じく Cloud Run の IAM に任せる。

接続ごとに次の順で処理する。1 つの接続の失敗で、ほかの接続を止めない。

1. 前回の取得より後に更新された Issue を一覧で取得し、紐付けに反映する。取得の起点は前回の開始時刻より少し前に戻し、取りこぼしを防ぐ。一覧には Pull Request も混ざるため除く
2. 解消した対象の Issue を閉じ、紐付けを解消済みにしてから、コメントを付ける。閉じる処理は繰り返しても結果が変わらないが、コメントは増えるため最後に 1 回だけ試す
3. 1 日以上取得できていない Issue を個別に確かめる。移管・削除された Issue は一覧に出ないため

同時に 2 本動かないようにする。

## 8. 権限・監査・画面

| 操作 | できる人 |
|---|---|
| Issue 用の接続の追加・変更・切断 | admin（`integration:*`） |
| Issue の作成、確認できない Issue の紐付けの解除 | `inventory:update` を持つ人 |

- 作成・クローズ・紐付けの解除を監査ログに残す。同期による操作は `system` とする
- Task の行に「Issue を作成」のボタンを置く。紐付けがあれば、代わりに Issue の番号・状態・担当者を出す
- Issue が閉じていて未解消のときは、次のスキャンで確認されることを添える
- 切断しても、GitHub の Issue はそのまま残る

## 9. 実装の手順

それぞれ別の PR にする。

1. [x] 要対応の判定を `apps/web` から `packages/db` に移す（動作は変えない）
2. [ ] `issue_links`、Issue 用の接続、手動での作成、Task の行への表示。利用者向けの手順（`integrations/github-issues.md`）も同じ PR に含める
3. [ ] 双方向の同期（§7）。`sota1235_terraform` に Cloud Scheduler を足す
4. [ ] Jira
5. [ ] 必要なら、自動での作成と Webhook

## 10. Jira を足すときに決めること

- 閉じるときに使う遷移。ワークフローによって違うため、設定が要る
- プロジェクト独自の必須項目の扱い
- API トークンの期限と更新
