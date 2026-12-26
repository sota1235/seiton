# seiton CLI

[seiton](https://github.com/sota1235/seiton) を端末・スクリプト・AI エージェントから使うためのコマンドラインツールです。現在は参照系のコマンドだけに対応しています。

## ログイン

```bash
seiton auth login --base-url https://<seiton の URL>
```

ブラウザで承認画面が開きます。トークンの名前・スコープ・有効期限を確認して承認すると、API トークンが OS のキーチェーンに保存されます。承認後にブラウザが開く `http://127.0.0.1:...` の URL には一度だけ使えるコードが含まれるため、他の人に渡さないでください。

- ブラウザを自動で開けないときは、表示された URL を**同じマシンの**ブラウザで開きます（`--no-browser` で自動起動を止められます）
- SSH 先などブラウザのない環境では、**Settings** 画面で発行した API トークンを標準入力から渡します: `seiton auth login --with-token < token.txt`
- CI では、環境変数 `SEITON_TOKEN` と `SEITON_BASE_URL` を設定すればログインは不要です
- キーチェーンが使えない環境では、警告を出して `~/.config/seiton/credentials.json`（本人のみ読み取り可）に保存します。`--storage file` で明示的に選ぶこともできます
- `seiton auth logout` は手元のトークンを消すだけです。無効にするには **Settings** 画面で失効してください

## コマンド

```bash
seiton whoami
seiton credential list --status all --search deploy
seiton credential get <id>
seiton location list --link-status unlinked
seiton task list --my-task
```

すべてのコマンドは `seiton --help`、引数は `seiton <コマンド> --help` で確認できます。

| 共通のフラグ | 内容 |
|---|---|
| `--format json\|table\|ndjson` | 出力形式。既定は端末なら `table`、パイプ先なら `json`。`table` は主な項目だけを表示します |
| `--profile <名前>` | 複数の seiton を使い分けるときの設定名（`SEITON_PROFILE` でも指定可） |
| `--base-url <URL>` | 接続先（`SEITON_BASE_URL` でも指定可） |
| `-q` / `-v` | 標準出力を出さない / リクエストの要約を標準エラー出力に出す |

エラーは標準エラー出力に `{"error":{"code","message","status","details"}}` の形で出ます。

| exit code | 意味 |
|---|---|
| 0 | 成功 |
| 1 | サーバーのエラー・想定外のエラー |
| 2 | 使い方の誤り |
| 3 | 未ログイン・トークンの期限切れや失効 |
| 4 | 権限不足 |
| 5 | 対象が見つからない |
| 6 | 競合 |
| 7 | 入力値の誤り |
| 8 | 接続・設定・前段プロキシのエラー |

## 認証プロキシの内側にある seiton に接続する

Google Cloud の Identity-Aware Proxy の内側にある場合は、通過に使うサービスアカウントを指定してログインします。`gcloud auth login` 済みで、そのサービスアカウントに対する `roles/iam.serviceAccountTokenCreator` が必要です。

```bash
seiton auth login --base-url https://<seiton の URL> \
  --proxy-auth gcp-iap-self-signed-jwt --proxy-service-account <サービスアカウントのメールアドレス>
```

別の方法で取得したトークンを `Proxy-Authorization` ヘッダで送る場合は、`--proxy-auth static` でログインし、環境変数 `SEITON_PROXY_TOKEN` に値を設定します。

## 開発

```bash
pnpm --filter @seiton/cli start whoami   # ソースから実行
pnpm --filter @seiton/cli build          # dist/index.js を生成
```

`src/commands/read-commands.ts` に 1 件足すと、参照系のコマンドが 1 つ増えます。
