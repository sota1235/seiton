# 仕様書: 外部の Issue との連携

> ステータス: **一部実装**（§9 の手順 2 まで完了。同期は未実装）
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
| seiton → Issue | 解消した（Issue は完了済み） | Issue には何もしない。同期を終える |
| Issue → seiton | 状態・担当者が変わった | 紐付けに保存し、Task の行に出す |
| Issue → seiton | 完了したが、解消していない | タスクは残し、「Issue 完了・未解消」と出す。Issue は開き直さない |
| Issue → seiton | Issue が見つからない（削除・権限なし） | 「Issue を確認できません」と出す |
| seiton → Issue | 対象の記録が seiton から削除された | Issue は開いたまま、記録が削除されたため同期を終える旨をコメントする |

- 次のどれかで同期を終える。終えた後は、同じ対象から新しい Issue を作れる
  - `resolved`: 解消した
  - `subject_deleted`: 対象の記録が削除された。鍵が失効したとは限らないため、**解消として扱わず、Issue を閉じない**
  - `disconnected`: Issue 用の接続を切断した。接続の行を残す切断でも終える。つなぎ直しても引き継がない
  - `unlinked`: 人が紐付けを外した。Issue の状態に関係なく、いつでも外せる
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
| `credential_id` / `location_id` | varchar(36) | 対象。削除されたら NULL にし、次の同期で `subject_deleted` として終える |
| `status` | varchar(50) | `creating` / `open` / `closed` / `unavailable` |
| `external_container` | varchar(200) | 作成したリポジトリ（`owner/repo`）。同期と照合には、接続の今の設定ではなくこの値を使う |
| `external_id` | varchar(100) | Issue の番号 |
| `external_node_id` | varchar(100) | Issue の node ID。書き込む前に、番号の指す Issue が作成したものと同じかを確かめる |
| `external_url` | varchar(2048) | Issue の URL |
| `external_assignee` | varchar(100) | 担当者の表示名（最初の 1 人） |
| `external_updated_at` | timestamptz | Issue の更新日時 |
| `ended_at` | timestamptz | 同期を終えた日時。NULL は同期中 |
| `end_reason` | varchar(50) | 終えた理由（§3） |
| `last_synced_at` | timestamptz | 最後に取得できた日時 |
| `last_error` | varchar(2000) | 最後の失敗 |
| `created_by` | varchar(36) | 作成した人 |
| `created_at` / `updated_at` | timestamptz | |

`credential_id` と `location_id` のそれぞれに、`ended_at IS NULL` を条件とする部分一意インデックスを張る。1 つの対象に同期中の Issue が 2 件できるのを DB で防ぐ。

作成先のリポジトリを変えても、作成済みの Issue は元のリポジトリのまま同期する。番号だけで照合すると、変更後のリポジトリにある無関係な Issue を閉じてしまう。

### 接続

`integrations` に種別 `github_issues` を足し、`config` の `issueRepository` に作成先を `owner/repo` の形で持つ。最初は 1 組織に 1 つとし、切断済みを除く部分一意インデックスで保証する。

- 秘密鍵は credentials DB に保存し、ほかの連携と同じくインベントリに自動で登録する（[spec-integration-credential-self-management.md](spec-integration-credential-self-management.md)）
- スキャンする種別としない種別を型（`ScannableIntegrationType`）で分け、`listScanTargets` と手動スキャンから `github_issues` を外す
- web が復号するのは、この種別の秘密鍵だけとする（`readGitHubIssuesCredential`）。スキャン用の認証情報は、これまでどおり scanner だけが復号する

## 5. GitHub App

スキャン用とは別の App を用意し、作成先のリポジトリだけにインストールする。

| 権限 | アクセス | 用途 |
|---|---|---|
| Issues | Read and write | Issue の作成・取得・コメント・クローズ |
| Metadata | Read-only | リポジトリが公開されていないかの確認 |

この 2 つ以外の権限が付いた App は断る。スキャン用の App の使い回しを防ぐため。

## 6. Issue の作成

1. 接続・対象・紐付けがすべて自分の組織のもので、§2 のタスクがあることを確かめる
2. App の権限と、リポジトリが `private` であることを確かめる。**`public` と `internal`、または確かめられないときは作らない**。`internal` は Enterprise の全員が読めるため。接続時だけでなく、作成のたびに確かめる
3. `issue_links` に `creating` の行を入れる
4. GitHub に Issue を作る
5. 番号と URL を保存し、`open` にする。URL は応答の値を使わず、リポジトリ名と番号から組み立てる

GitHub が 4xx を返したら、作られていないので行を消す。5xx と通信の失敗では、行を残して次に照合する。

GitHub で作成できたのに 5 が失敗すると、応答からは成否が分からない。本文に紐付けの ID を HTML コメントで埋めておき、次に「Issue を作成」を押したときと、次の同期で照合する。引き取るのは、seiton の App が作った Issue に限る（ほかの人が同じ ID を本文に書いても引き取らない）。見つかれば引き取り、作成から 10 分たっても見つからなければ `creating` の行を消して作り直せるようにする。

照合が終わる前に Issue 用の App を別の App に差し替えると、前の App が作った Issue を引き取れず、2 件目を作ることがある。

**載せるもの**: Credential の名前か Location の識別子、サービスと種別、タスクの種別、期限、seiton へのリンク。

リポジトリを読める人には、これらが見える。接続の画面でそのことを伝える。

**載せないもの**: `identifier_hint`、`raw_metadata`、設定者のメールアドレス、メモ。

名前や識別子は外部から取り込んだ値なので、インラインコードとして書き、メンションや Markdown として解釈されないようにする。改行は空白に置き換え、区切りのバッククォートは、値に含まれる最も長い連続より 1 つ多くする。タイトルでは Markdown が使えないため、`@` の直後にゼロ幅スペースを入れる。

## 7. 同期の実行

scanner に `POST /sync/issues` を足し、Cloud Scheduler から 5 分ごとに呼ぶ。呼び出しの認証は `/drain` と同じく Cloud Run の IAM に任せる。

接続ごとに次の順で処理する。1 つの接続の失敗で、ほかの接続を止めない。

1. 作成したリポジトリごとに、前回の取得より後に更新された Issue を一覧で取得し、紐付けに反映する。取得の起点は前回の開始時刻より少し前に戻し、取りこぼしを防ぐ。一覧には Pull Request も混ざるため除く
2. 解消した対象の Issue を閉じ、同期を終えてから、コメントを付ける。閉じる処理は繰り返しても結果が変わらないが、コメントは増えるため最後に 1 回だけ試す
   コメントする前に、リポジトリが `private` のままかを確かめる。違えば、閉じるだけにする
3. 1 日以上取得できていない Issue を個別に確かめる。移管・削除された Issue は一覧に出ないため

同時に 2 本動かないようにする。`last_error` には、固定の文と HTTP のステータスだけを入れる。トークンや応答の中身は入れない。

## 8. 権限・監査・画面

| 操作 | できる人 |
|---|---|
| Issue 用の接続の追加・変更・切断 | admin（`integration:*`） |
| Issue の作成、紐付けの解除 | `inventory:update` を持つ人 |

- Issue の作成と紐付けの解除は、画面からだけできる。API トークンでは呼べない。組織の外に書き込む操作のため
- 作成・クローズ・紐付けの解除を、対象の Credential / Location の監査ログに残す。同期による操作は `system` とする
- Task の行に「Issue を作成」のボタンを置く。紐付けがあれば、代わりに Issue の番号を出す。状態と担当者は、同期（手順 3）ができてから出す。それまでは古い状態を見せることになるため
- Issue が閉じていて未解消のときは、次のスキャンで確認されることを添える
- 切断すると同期中の紐付けを終える（§3）。GitHub の Issue はそのまま残る

## 9. 実装の手順

それぞれ別の PR にする。

1. [x] 要対応の判定を `apps/web` から `packages/db` に移す（動作は変えない）
2. [x] `issue_links`、Issue 用の接続、手動での作成（`creating` の行の照合を含む）、紐付けの解除、Task の行への表示。同期がまだないため、解消しても Issue は閉じない。利用者向けの手順（`integrations/github-issues.md`）も同じ PR に含める
3. [ ] 双方向の同期（§7）。`sota1235_terraform` に Cloud Scheduler を足す
4. [ ] Jira
5. [ ] 必要なら、自動での作成と Webhook

## 10. Jira を足すときに決めること

- 閉じるときに使う遷移。ワークフローによって違うため、設定が要る
- プロジェクト独自の必須項目の扱い
- API トークンの期限と更新
