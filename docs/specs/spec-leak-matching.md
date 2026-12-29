# 仕様書: 漏洩したキーと台帳の突合

> ステータス: **一部実装**（§7 の手順 1・2 と、手順 3 のスコープ）
> 最終更新: 2026-12-27

gitleaks などのシークレットスキャナの結果を台帳と突き合わせ、漏洩したキーの持ち主と、今も使えるかどうかを Task 画面に出す。この設計にした理由と採用しなかった案は [ADR 023](../adr/023-leak-matching-by-identifier.md) を参照。

使う場面は 2 つあり、どちらも同じ CLI コマンドで取り込む。

- **棚卸し**: 過去の履歴を一度に調べる
- **継続的な検知**: CI から定期的に送る

## 1. 対象

| キー | 突合に使う ID | 台帳の列 |
|---|---|---|
| AWS IAM Access Key | Access Key ID（`AKIA` + 16 文字） | `identifier_hint`（スキャナが全文を保存） |
| Google Cloud Service Account Key | `private_key_id`（16 進数 40 桁） | `identifier_hint`（スキャナが全文を保存） |

どちらも完全一致で突合する。次のものは対象外とする。

- 一時的な認証情報（`ASIA`）。短時間で失効するため
- ID が分からないもの。AWS の Secret Access Key だけが見つかった場合など。CLI が件数と場所を表示し、黙って捨てない
- ほかのサービスのキー

## 2. 取り込み

```bash
gitleaks git --redact --report-format json --report-path report.json
seiton leak import report.json
```

CLI はレポートの値を使わず、コミット・ファイル・行番号から手元の Git を読み直して ID を取り出す。`--redact` 付きのレポートで動くため、値を含むファイルを作らずに済む。

| gitleaks の `RuleID` | 読む範囲 | 取り出すもの |
|---|---|---|
| `aws-access-token` | 検出された行 | `AKIA` で始まる Access Key ID |
| `private-key` | 検出された範囲とその前後 10 行 | 最も近い `private_key_id`。なければ対象外 |

- 上の範囲に ID がなければ、検出された行の base64 を展開して探す（Kubernetes の Secret など）
- `gitleaks dir` の結果はコミットを持たないため、受け付けない
- 浅いクローンのときや、手元のクローンから読めないものがあるときは、読めた分を送ったうえで、失敗として終了する（調べられなかった履歴があることに気づけるように）
- リポジトリ名とホスト（`github.com` など）は `git remote` から求め、URL に含まれる認証情報は捨てる。SSH の別名は `ssh -G` で実際のホスト名に直す。ホストは、別のホストにある同名のリポジトリの区別と、見つかった場所へのリンクに使い、`--repository` で名前を指定したときは送らない。`--repository` で上書きできる。表記の違いで重複しないよう、末尾の `.git` を除いて小文字に揃える
- `--dry-run` で、送る内容だけを表示する
- 取り込んだキーのうち、台帳にあるものとないものの数を表示する
- 対象外のルールで見つかったものは、ルールごとの件数だけを表示する

TruffleHog の JSON は後から対応する。AWS は `Redacted`、Google Cloud は `ExtraData.private_key_id` に ID が入るため、`Raw` などの値の項目は読まない。

### 送るもの・送らないもの

| 送る | 送らない |
|---|---|
| キーの種類、ID、リポジトリとそのホスト、パス、行番号、コミット、検出したツール | キーの値、該当行の内容、コミットの作者とメッセージ |

API（`POST /api/leaks/import`、1 回 500 件まで）も ID の形式を §1 のとおり検証し、合わないものは 400 で拒否する。古い CLI や誤った呼び出しから値が入るのを防ぐ。

## 3. データモデル

### `leak_findings`（新設）

| 列 | 型 | 説明 |
|---|---|---|
| `id` | varchar(36) | 主キー |
| `organization_id` | varchar(36) | 組織 |
| `key_kind` | varchar(50) | `aws_access_key` / `gcp_service_account_key` |
| `identifier` | varchar(50) | §1 の ID |
| `repository` | varchar(200) | `owner/repo` |
| `repository_host` | varchar(253) | `github.com` など。分からなければ空文字 |
| `path` | varchar(2048) | ファイルのパス |
| `line` | integer | 行番号 |
| `path_hash` | varchar(64) | パスの SHA-256 |
| `commit_sha` | varchar(64) | コミット |
| `source` | varchar(50) | `gitleaks` / `trufflehog` |
| `first_detected_at` / `last_detected_at` | timestamptz | 最初と最後に取り込んだ日時 |

`(organization_id, identifier, repository_host, repository, path)` を一意とし、同じ場所を何度送っても増やさず、行番号・コミット・`last_detected_at` だけを更新する。パスが長くインデックスの上限を超えうるため、一意性はパスのハッシュで担保する。ホストが分からないものは、ほかが同じ行があれば同じ場所とみなす。

### `leak_dismissals`（新設）

キーごとの「対応不要」。`organization_id`・`identifier`・`reason`（`test` / `revoked` / `accepted`）・`note`（varchar(500)）・`dismissed_by`・`dismissed_at`・`covered_until` を持つ。

`(organization_id, identifier)` を一意とし、取り消すと行を消す。`covered_until` は、対応不要にした人が見ていた場所のうち最後に見つかったものの `first_detected_at`。これより後に新しい場所で見つかったら、もう一度タスクに出す。画面を開いている間に取り込まれた場所を、見ないまま対応不要にしないためである。

### 突合

Credential との対応は保存せず、読むたびに ID で突合する。台帳にないキーも、後からスキャンや手動で登録されれば自動でつながる。

## 4. タスクの導出

キーごとに 1 件のタスク `leaked` を出す。

| 突合の結果 | 表示 | 並び順 |
|---|---|---|
| 台帳にあり、使える | 漏洩 | 1 |
| 台帳にない | 漏洩、台帳になし | 2 |
| 台帳にあり、無効化されただけ（`issuer_status = 'inactive'`） | 漏洩、無効化済み | 3 |
| 発行元で失効・削除された、有効期限が切れた、または発行元の一覧から消えた | 出さない | — |
| 発行元と同期していない（手動で登録した、または連携を切断した）Credential で、アーカイブ済み | 出さない | — |
| 対応不要にした | 出さない | — |

- **ファイルを消しても解消としない。** Git の履歴に値が残るため、キーの失効だけを解消とする
- 無効化は発行元で元に戻せるため、解消としない
- 発行元の一覧から消えたキーは、権限の変更で見えないだけの可能性もある。漏洩のタスクは消えるが、`issuer_missing` のタスクは残る
- 同じ ID の Credential が複数あれば、発行元と同期しているものの状態を使う。その中では、対応が必要なものを優先する
- 発行元と同期していない Credential は、失効を seiton で確かめられない。「今も使える」とは出さず、失効させてからアーカイブするよう案内する
- 「自分のタスクだけ」では、台帳にないキーと未接続の案内は出さない。誰のものか分からないため
- 台帳にあるキーは、ほかのタスクと同じく Issue を作れる。台帳にないキーは、紐付ける Credential がないため作れない。対応不要にしてもキーは使えるままなので、作成済みの Issue は閉じない
- そのサービスを接続していない組織では、台帳にないキーを 1 件ずつ並べず、接続を案内する 1 行にまとめる

## 5. 画面

| 画面 | 変更 |
|---|---|
| Task | タブ「漏洩」を足す。対応不要にしたキーがあれば「対応不要にしたものも表示」を出し、一覧に含められる。件数には含めない |
| Credential の詳細 | 先頭に「漏洩箇所」を出す。発行元の設定ページを開くボタンと「対応不要にする」を置く。対応が要らなくなった後も、見つかった場所は残す |
| 台帳にないキーの詳細（新設。`/inbox/leaks/[id]`） | 漏洩箇所と ID を出す。「Credential を登録」と「対応不要にする」を置く。後から台帳に入ったキーは、Credential の詳細へ移る |

紐付けされた Location は、失効の前に差し替えが必要な場所なので、漏洩箇所のすぐ下に置く。

見つかった場所は、コミット時点のファイルへのリンクにする。URL の書式が分かる `github.com` と `gitlab.com` だけを対象とし、ほかはリンクにしない。

## 6. 権限・監査

| 操作 | できる人 |
|---|---|
| 取り込み | `inventory:create` を持つ人。CI では下の専用スコープのトークン |
| 対応不要にする・取り消す | `inventory:update` を持つ人。漏洩を見えなくする操作なので、API トークンではできない |

- 取り込みだけができる API トークンのスコープ `leak_import` を用意する。`write` は台帳全体を変更できるため、CI には置かない。`read` も含めず、`GET /api/me` も呼べない（持ち主の名前とメールアドレスが読めるため）
- `leak_import` のトークンが CI から漏れると、偽の漏洩箇所を登録でき、ID を知っているキーが台帳にあるかどうかも分かる。台帳の内容は読めず、変更もできない
- 取り込み（件数だけ）と、対応不要の設定・取り消しを監査ログに残す。後者は、台帳にあるキーなら Credential の変更履歴に出す

## 7. 実装の順番

1. AWS と Google Cloud のスキャナで、無効化されたキーを `issuer_status = 'inactive'` として保存する（**完了**）
   - `isIssuerDead` は `active` 以外を失効として扱うため、無効化しただけのキーもアーカイブできるようになり、`issuer_dead` のタスクが出る。Anthropic・OpenAI の `inactive` と同じ扱い。発行元で有効に戻せるため、タスクではアーカイブの前に削除を促す
2. gitleaks の取り込み・突合・画面（棚卸しで使える。**完了**）
3. CI で使えるようにする
   - `leak_import` スコープ（**完了**）
   - Slack への通知
4. TruffleHog への対応
