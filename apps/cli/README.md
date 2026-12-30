# seiton CLI

[seiton](https://github.com/sota1235/seiton) を端末・スクリプト・AI エージェントから使うためのコマンドラインツールです。API キーなどの登録・更新と、一覧・詳細の表示ができます。インテグレーションの接続や各種設定は画面から行います。

## インストール

Node.js 22.12 以上が必要です。

```bash
npm install -g @sota1235/seiton-cli
seiton --version
```

## ログイン

```bash
seiton auth login --base-url https://<seiton の URL>
```

ブラウザで承認画面が開きます。トークンの名前・スコープ・有効期限を確認して承認すると（登録や更新をするなら、スコープは**読み取りと書き込み**を選びます）、ログイン情報が OS のキーチェーンに保存されます。保存されるのは 1 時間で切れるトークンと、それを更新するためのトークンで、更新は自動で行われます。30 日間使わないか、選んだ有効期限が来るとログインが切れます。承認後にブラウザが開く `http://127.0.0.1:...` の URL には一度だけ使えるコードが含まれるため、他の人に渡さないでください。

- ブラウザを自動で開けないときは、表示された URL を**同じマシンの**ブラウザで開きます（`--no-browser` で自動起動を止められます）
- SSH 先などブラウザのない環境では、**Settings** 画面の **API トークン** タブで発行した API トークンを標準入力から渡します: `seiton auth login --with-token < token.txt`
- CI では、環境変数 `SEITON_TOKEN` と `SEITON_BASE_URL` を設定すればログインは不要です
- キーチェーンが使えない環境では、警告を出して `~/.config/seiton/credentials.json`（本人のみ読み取り可）に保存します。`--storage file` で明示的に選ぶこともできます
- `seiton auth logout` は手元のログイン情報を消し、サーバー側でも失効します。ログインし直したときも、前のログインを失効します。`--with-token` で渡したトークンは失効しないので、不要になったら **Settings** 画面の **API トークン** タブで失効してください

## コマンド

```bash
seiton whoami
seiton credential list --status all --search deploy
seiton credential get <id>
seiton location list --link-status unlinked
seiton task list --my-task
seiton task list --page 1 --limit 50   # 件数が多いときは区切って取得する
```

キーを発行したら、その場で登録して設置先と紐付けます。**キーの値そのものは渡さず、末尾 4 文字だけを `--hint` に渡してください。**

```bash
seiton service list                                   # サービス・キータイプ・ロケーションタイプの ID を調べる
seiton credential create --service <id> --key-type <id> --hint ab12 --purpose "本番デプロイ" --if-not-exists
seiton location list --search <リポジトリ名>             # 設置先を探す
seiton link create --credential <id> --location <id>
seiton credential update <id> --last-rotated-at now   # ローテーションした
seiton credential archive <id> --yes                  # 使わなくなった
seiton note update <id> --body-file note.md           # 本文は Markdown で 5000 文字まで
seiton integration scan <id> --wait
```

`--if-not-exists` を付けると、サービス・キータイプ・末尾が同じ稼働中の Credential があれば、作らずにそれを返します。アーカイブや、紐付け・管理者の解除など影響の大きい操作は、`--yes` を付けないと実行されません。

`integration scan --wait` は、スキャンが失敗または中断したときに exit code 1 で終わります。一部だけ失敗したとき（`partial`）は 0 で終わるため、必要なら出力の `status` を確認してください。

gitleaks や TruffleHog が見つけた漏洩キー（AWS の IAM アクセスキーと Google Cloud のサービスアカウントキー）を台帳と突き合わせるには、調べたリポジトリの中で次を実行します。送るのはキーの ID と場所だけで、値は送りません。

```bash
gitleaks git --redact --report-format json --report-path report.json
seiton leak import report.json   # --dry-run で送る内容を確認できる

# TruffleHog（3.90.9 以降）。出力にキーの値が入るため、ファイルに残さず直接渡す
trufflehog git file://. --json --no-verification --fail-on-scan-errors | seiton leak import -
```

浅いクローンや、読めないコミットがあるときは、読めた分だけを送り、exit code 1 で終わります。

すべてのコマンドは `seiton --help`、引数は `seiton <コマンド> --help` で確認できます。

| 共通のフラグ | 内容 |
|---|---|
| `--format json\|table\|ndjson` | 出力形式。既定は端末なら `table`、パイプ先なら `json`。`table` は主な項目だけを表示します |
| `--profile <名前>` | 複数の seiton を使い分けるときの設定名（`SEITON_PROFILE` でも指定可） |
| `--base-url <URL>` | 接続先（`SEITON_BASE_URL` でも指定可） |
| `-y` / `--yes` | 影響の大きい操作を確認済みとして実行する |
| `--dry-run` | 送信せずに、リクエストの内容を JSON で表示する |
| `-q` / `-v` | 標準出力を出さない / リクエストの要約を標準エラー出力に出す |

呼び出せる回数には、トークンごとに上限（1 分に 300 回、うち登録や変更は 120 回）があります。上限に達すると、自動で待ってやり直します。合計 60 秒待っても通らなければ `RATE_LIMITED` で終わります。

エラーは標準エラー出力に `{"error":{"code","message","status","details"}}` の形で出ます。

| exit code | 意味 |
|---|---|
| 0 | 成功 |
| 1 | サーバーのエラー・回数の上限（`RATE_LIMITED`）・想定外のエラー |
| 2 | 使い方の誤り |
| 3 | 未ログイン・トークンの期限切れや失効 |
| 4 | 権限不足 |
| 5 | 対象が見つからない |
| 6 | 競合 |
| 7 | 入力値の誤り |
| 8 | 接続・設定・前段プロキシのエラー |

## AI エージェントから使う

- `seiton mcp`: MCP サーバー（stdio）として起動します。Claude Code なら `claude mcp add seiton -- seiton mcp`、ほかのクライアントでは `{ "command": "seiton", "args": ["mcp"] }` を設定します。読み取りのみのトークンでは、参照系のツールだけを出します。手元のファイルを読む `leak import` などは CLI から実行してください
- `seiton agent-guide`: `AGENTS.md` や `CLAUDE.md` に貼る使い方の要約を出力します。`--skill` を付けると Claude Code の `SKILL.md` 形式になります
- `seiton schema`: 全コマンドの引数を JSON Schema で出力します（`--command "credential create"` で 1 つに絞れます）

## 認証プロキシの内側にある seiton に接続する

Google Cloud の Identity-Aware Proxy の内側にある場合は、`gcloud auth login` 済みで、通過に使うサービスアカウントに対する `roles/iam.serviceAccountTokenCreator` を持っている必要があります。

使うサービスアカウントは、seiton 側に設定されていれば（環境変数 `CLI_IAP_SERVICE_ACCOUNT`）、ブラウザで承認したときに CLI へ渡されて保存されます。設定されていないときや `--with-token` でログインするときは、次のように指定します。

```bash
seiton auth login --base-url https://<seiton の URL> \
  --proxy-auth gcp-iap-self-signed-jwt --proxy-service-account <サービスアカウントのメールアドレス>
```

別の方法で取得したトークンを `Proxy-Authorization` ヘッダで送る場合は、`--proxy-auth static` でログインし、環境変数 `SEITON_PROXY_TOKEN` に値を設定します。

## 開発

```bash
pnpm --filter @sota1235/seiton-cli start whoami   # ソースから実行
pnpm --filter @sota1235/seiton-cli build          # dist/index.js を生成
pnpm --filter @sota1235/seiton-cli package:check  # 公開物を作り、インストールして動くことを確かめる
```

コマンドは `src/commands/read-commands.ts`（参照系）と `src/commands/write-commands.ts`（登録・更新系）・`src/commands/leak-commands.ts`（漏洩したキーの取り込み）の定義から作られ、`seiton schema` の出力と MCP のツールにも反映されます。手元のファイルを読むコマンドやオプションには、定義に `cliOnly` か `inline` を付けます。npm への公開手順は [docs/guides/release-cli.md](https://github.com/sota1235/seiton/blob/main/docs/guides/release-cli.md) を参照してください。
