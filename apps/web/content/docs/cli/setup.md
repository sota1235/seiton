---
title: CLI のセットアップ
description: 端末や AI エージェントから seiton を操作する CLI のインストールとログイン
order: 1
---

# CLI のセットアップ

seiton CLI を使うと、Credential の登録・更新や一覧の確認を、端末・スクリプト・AI エージェントから行えます。

## インストールする

Node.js 22.12 以上が必要です。

```bash
npm install -g @sota1235/seiton-cli
seiton --version
```

社内の registry から配布している環境では、先に取得先の設定が必要です。seiton の管理者に確認してください。

## ログインする

1. 次のコマンドを実行します

   ```bash
   seiton auth login --base-url https://<seiton の URL>
   ```

2. ブラウザに **CLI のログインを承認** 画面が開きます。**スコープ** と **有効期限** を確認して承認します。登録や更新をするなら、スコープは **読み取りと書き込み** を選びます
3. 端末に戻り、`seiton whoami` で自分の名前が表示されることを確認します

承認すると、ログイン情報が OS のキーチェーンに保存されます。**Settings** 画面の **API トークン** タブには「CLI のログイン」として表示されます。

ログイン情報は 1 時間ごとに自動で更新されます。次のときはログインが切れるので、もう一度 `seiton auth login` を実行してください。

- 承認したときに選んだ **有効期限** が来た
- 30 日間使わなかった
- **API トークン** タブで失効した
- 古いログイン情報がもう一度使われた（エラーの `TOKEN_REUSED`）。端末のバックアップを戻したときなどに起こります。心当たりがなければログイン情報が盗まれた可能性があるため、seiton の管理者に伝えてください

CLI 0.1.0 では新しくログインできません。`npm install -g @sota1235/seiton-cli@latest` で更新してください。

ブラウザのない環境では、[API トークンを発行](/docs/settings/api-tokens)して標準入力から渡します。

```bash
seiton auth login --base-url https://<seiton の URL> --with-token < token.txt
rm token.txt
```

キーチェーンを使えない環境では、警告を表示したうえで、ログイン情報を `~/.config/seiton/credentials.json`（本人だけが読めるファイル）に保存します。

CI では、環境変数 `SEITON_BASE_URL` と `SEITON_TOKEN` を設定すればログインは不要です。トークンは CI のシークレットに登録し、変更をしないなら **読み取りのみ** のスコープで発行してください。

### Identity-Aware Proxy の内側にある場合

先に `gcloud auth login` を済ませておけば、ログインの手順は同じです。IAP を通過するための設定は、ブラウザで承認したときに自動で保存されます。通過に必要な権限がないというエラーが出たら、seiton の管理者に付与を依頼してください。

次の場合は自動で設定されないため、seiton の管理者に確認したサービスアカウントを指定してログインします。

- ブラウザで承認しても、IAP に止められたというエラー（`PROXY_AUTH`）が出る（seiton 側で自動設定が有効になっていない）
- `--with-token` でログインする

```bash
seiton auth login --base-url https://<seiton の URL> \
  --proxy-auth gcp-iap-self-signed-jwt \
  --proxy-service-account <サービスアカウントのメールアドレス>
```

## キーを登録する

発行したキーを登録し、設置先の Location と紐付ける例です。

```bash
seiton service list
seiton credential create --service <サービスの ID> --key-type <キータイプの ID> --hint ab12 --purpose "本番デプロイ"
seiton location list --search <設置先の名前>
seiton link create --credential <Credential の ID> --location <Location の ID>
```

**キーの値そのものは渡さないでください。** `--hint` に渡すのは末尾の 4 文字だけです。GitHub や OpenAI のトークンなど形で見分けられる値は、用途やノートの本文に入っていても送信前に拒否しますが、すべての値を見つけられるわけではありません。

アーカイブや紐付けの解除など影響の大きい操作には `--yes` が必要です。`--dry-run` を付けると、送信せずに内容を確認できます。すべてのコマンドは `seiton --help` で確認できます。

## 漏洩したキーを取り込む

[gitleaks](https://github.com/gitleaks/gitleaks) または [TruffleHog](https://github.com/trufflesecurity/trufflehog) が Git の履歴から見つけたキーを、seiton に登録済みの Credential と突き合わせます。対象は AWS の IAM アクセスキーと、Google Cloud のサービスアカウントキーです。ログインするときに、スコープは **読み取りと書き込み** を選んでください。

調べるリポジトリの一番上のディレクトリで、使っているツールのコマンドを実行します。

gitleaks の場合:

```bash
gitleaks git --redact --report-format json --report-path report.json
seiton leak import report.json
```

TruffleHog（3.90.9 以降）の場合:

```bash
trufflehog git file://. --json --no-verification --fail-on-scan-errors | seiton leak import -
```

- CLI 0.2.0 以前では使えません。`npm install -g @sota1235/seiton-cli@latest` で更新してください
- TruffleHog の出力には**キーの値がそのまま含まれます**。ファイルに保存せず、上のように直接渡してください
- `--no-verification` を付けないと、TruffleHog は見つけたキーを使って発行元に接続し、有効かどうかを確かめます。キーの最終使用日時が変わるため、付けることをおすすめします
- `--fail-on-scan-errors` を付けないと、履歴の一部を調べられなくても、TruffleHog は成功として終わります
- AWS のキーは、アクセスキー ID とシークレットアクセスキーが近くにあるときだけ見つかります。Google Cloud のキーは、JSON 形式のものだけが対象です
- base64 の中で見つかったキーは、行番号が実際とずれることがあります

seiton に送るのは、キーの ID と見つかった場所（リポジトリとそのホスト・パス・行番号・コミット）だけです。**キーの値は送りません。** 送る内容は `--dry-run` で確認できます。

| 出力の項目 | 内容 |
| --- | --- |
| `created` / `updated` | 新しく見つかった場所の数と、取り込み済みの場所の数 |
| `keys.inInventory` | seiton に登録されているキーの数 |
| `keys.notInInventory` | seiton に登録されていないキーの数 |
| `skipped` | 取り込めなかったものの場所と理由。ID が分からない秘密鍵（`no_key_id`）や、AWS の一時的な認証情報（`temporary_credential`）、コミットメッセージなどファイル以外で見つかったもの（`not_in_file`）、まだコミットしていない変更（`not_committed`）など |
| `unsupportedRules` | 対象外の種類のキーが見つかった件数 |

- 履歴の一部しかないクローンでは、調べられなかった履歴があるため、失敗として終了します。`git fetch --unshallow` で履歴をすべて取得してから、スキャンからやり直してください
- リポジトリの名前は `origin` の URL から求めます。求められないときは `--repository <owner/repo>` で指定します

取り込んだキーは **Task** 画面の「漏洩」に表示されます。見かたと対応のしかたは [漏洩したキーに対応する](/docs/inventory/leaked-keys) を参照してください。

### CI で定期的に取り込む

CI には、取り込みだけができるトークンを置きます。

1. **Settings** 画面の **API トークン** タブで、スコープに **漏洩したキーの取り込みのみ** を選んで [トークンを発行](/docs/settings/api-tokens) します。このトークンでは、台帳を見ることも変更することもできません
2. CI のシークレットに `SEITON_TOKEN` という名前で登録します
3. 履歴をすべて取得し、スキャンと `seiton leak import` を続けて実行します

GitHub Actions で gitleaks を使う例です。gitleaks は、事前にインストールしておいてください。

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0 # 履歴をすべて取得する
# ここで gitleaks をインストールする
- run: gitleaks git --redact --report-format json --report-path report.json --exit-code 0
- run: npx --yes @sota1235/seiton-cli leak import report.json
  env:
    SEITON_BASE_URL: https://<seiton の URL>
    SEITON_TOKEN: ${{ secrets.SEITON_TOKEN }}
```

TruffleHog を使う場合は、2 つの `run` を次のものに置き換えます。`shell: bash` を付けないと、TruffleHog が失敗しても成功として終わります。

```yaml
- run: trufflehog git file://. --json --no-verification --fail-on-scan-errors | npx --yes @sota1235/seiton-cli leak import -
  shell: bash
  env:
    SEITON_BASE_URL: https://<seiton の URL>
    SEITON_TOKEN: ${{ secrets.SEITON_TOKEN }}
```

- このトークンでは、キーが台帳にあるかどうかは分かりません。出力に `keys` は含まれず、CLI 0.2.0 では常に 0 件と表示されます。**Task** 画面で確認してください
- gitleaks に `--exit-code 0` を付けないと、キーが見つかったときに失敗として終了し、取り込みまで進みません
- 同じキーを何度取り込んでも、見つかった場所は重複しません
- トークンは発行した人のものとして動きます。有効期限が切れる前や、その人が組織を離れる前に、新しいトークンに差し替えてください
- seiton が Identity-Aware Proxy の内側にある場合は、トークンだけでは接続できません。seiton の管理者に確認してください

## AI エージェントから使う

Claude Code や Cursor などに MCP サーバーとして設定できます。手順は [AI エージェントから使う](/docs/cli/agents) を参照してください。

## 使うのをやめる

`seiton auth logout` を実行すると、手元に保存したログイン情報を消し、サーバー側でも失効します。`seiton auth login` でログインし直したときも、前のログインは自動で失効します。

端末をなくしたときなど、CLI を使えない場合は、**Settings** 画面の **API トークン** タブで **失効する** を選びます。管理者は他のメンバーのログインも失効できます。

次の場合は失効されません。不要になったら、**Settings** 画面の **API トークン** タブで **失効する** を選んでください。

- `--with-token` で渡したトークン（CI や別の端末でも使っている可能性があるため）
- CLI 0.1.0 でログインしたときのトークン
- 通信できないなどの理由で失効に失敗したとき（警告が表示されます）
