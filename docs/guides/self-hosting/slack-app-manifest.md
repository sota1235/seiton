# Slack App の manifest を管理する

Slack App の権限や Request URL は、manifest という 1 つのファイルで決まる。seiton が必要とする内容は、版ごとに [apps/slack-app/manifest.json](../../../apps/slack-app/manifest.json) に置いてある。seiton を更新して必要な権限が増えたのに、Slack の設定をそのままにすると、その機能だけが動かない。

このページには、manifest の内容と、seiton の更新に合わせて Slack に反映する方法を書く。はじめて App を作る手順は、[セルフホスティングの「Slack App」](README.md#slack-app)を参照する。

## 目次

- [manifest の内容](#manifest-の内容)
- [seiton を更新するとき](#seiton-を更新するとき)
- [画面で反映する](#画面で反映する)
- [ワークフローで反映する](#ワークフローで反映する)
- [権限が変わったとき](#権限が変わったとき)
- [セキュリティの確認](#セキュリティの確認)
- [うまく動かないとき](#うまく動かないとき)

## manifest の内容

| 項目 | 内容 | 理由 |
|---|---|---|
| `oauth_config.scopes.bot` | `chat:write`・`im:write` | 期限の通知と、入力を依頼する DM を送る |
| | `users:read`・`users:read.email` | Slack の人と seiton のメンバーを、メールアドレスで対応付ける |
| | `channels:read`・`groups:read` | 通知先のチャンネルを一覧から選べるようにする |
| | `channels:join` | 選んだ公開チャンネルに App が参加する |
| `settings.interactivity` | 有効。Request URL は slack-app の `/slack/events` | DM のボタンとモーダルの操作を受け取る |
| `settings.socket_mode_enabled` | `false` | slack-app は HTTP で受ける |
| `settings.token_rotation_enabled` | `false` | `SLACK_BOT_TOKEN` を環境変数で渡しているため。有効にするとトークンが 12 時間で切れ、元に戻せない |
| `settings.org_deploy_enabled` | `false` | 1 つのデプロイにつなぐワークスペースは 1 つ（[ADR 032](../../adr/032-one-slack-workspace-per-deployment.md)） |
| `features.app_home` | Messages タブだけを表示し、入力欄は出さない | DM はここに届く。seiton は返信を読まない |

イベント（Event Subscriptions）とスラッシュコマンドは使わない。

### 変えてよいところ

| 項目 | 変え方 |
|---|---|
| slack-app の URL | manifest の `https://slack-app.example.com` は仮の値。自分の slack-app の URL に置き換える。パス（`/slack/events`）は変えない |
| App の名前 | `display_information.name` と `features.bot_user.display_name`。35 文字まで |
| アイコン | manifest には含まれない。Slack の App の設定の **Basic Information** で設定する |

ほかの項目は変えない。権限を減らすとその機能が動かなくなり、増やしても seiton は使わない。

## seiton を更新するとき

manifest が変わるのは、Slack を使う機能が増えたときなどに限られる。変わったかどうかは、[ファイルの履歴](https://github.com/sota1235/seiton/commits/main/apps/slack-app/manifest.json)で分かる。

変わっていたら、**イメージを入れ替える前に**反映する。権限が増えた版のコードは、App をインストールし直すまで、その権限が要る Slack の API を呼べない。

1. 新しい版の manifest を Slack に反映する（[画面](#画面で反映する)か[ワークフロー](#ワークフローで反映する)）
2. 権限が変わっていたら、[App をインストールし直す](#権限が変わったとき)
3. [イメージと版](README.md#イメージと版)の順で、migration とイメージを更新する

変わっていない版の manifest を反映しても、何も起きない。ワークフローを使うなら、更新のたびに実行しておけば見落とさない。

## 画面で反映する

1. 使う版の manifest を開く。URL の `<コミット SHA>` は、イメージのタグの `sha-` より後ろ

   ```
   https://github.com/sota1235/seiton/blob/<コミット SHA>/apps/slack-app/manifest.json
   ```

2. [Slack API の Your Apps](https://api.slack.com/apps) で App を開き、**App Manifest** を選ぶ
3. **JSON** のタブの内容を、manifest の内容にすべて置き換える。[変えてよいところ](#変えてよいところ)は、自分の値に直す
4. **Save Changes** を押す。権限が変わったときは、[App をインストールし直す](#権限が変わったとき)

## ワークフローで反映する

版を指定して実行すると、その版の manifest を Slack に反映する GitHub Actions のワークフロー。見本を [examples/deploy-slack-manifest.yml](examples/deploy-slack-manifest.yml) に置いてある。

1. 指定した版の manifest を、このリポジトリから取る
2. slack-app の URL と App の名前を、自分のデプロイのものに置き換える
3. 今の Slack の設定との差分を表示する
4. Slack の API（[`apps.manifest.update`](https://docs.slack.dev/reference/methods/apps.manifest.update)）で、設定を置き換える
5. 権限が変わったら、インストールし直すよう警告を出す

外部のアクションは使わず、`curl` と `jq` だけで動く。seiton をデプロイしている自分のリポジトリに置く。

### 1. サービストークンを発行する

Slack の API を呼ぶために、Slack CLI の[サービストークン](https://docs.slack.dev/tools/slack-cli/guides/authorizing-the-slack-cli/#ci-cd)を使う。期限がなく、CI から使うためのトークン。

トークンは、発行した人として動く。**App を作った人か、App の Collaborators に入っている人**が発行する。

1. 手元に [Slack CLI を入れる](https://docs.slack.dev/tools/slack-cli/guides/installing-the-slack-cli-for-mac-and-linux/)
2. 次を実行する

   ```bash
   slack auth token
   ```

3. 表示された `/slackauthticket` で始まる 1 行を、App のあるワークスペースの Slack に貼って送信し、許可する
4. Slack に表示されたコードを、端末に貼る。`xoxp-` で始まるトークンが表示される

トークンはこのときしか表示されない。次の手順で登録するまで、どこにも保存しない。

### 2. ワークフローを置く

自分のリポジトリのルートで実行する。

```bash
mkdir -p .github/workflows
curl -fsSL -o .github/workflows/deploy-slack-manifest.yml \
  https://raw.githubusercontent.com/sota1235/seiton/main/docs/guides/self-hosting/examples/deploy-slack-manifest.yml
```

中身を読んでから、コミットして既定のブランチに入れる。

### 3. 値を登録する

リポジトリの **Settings** > **Secrets and variables** > **Actions** で登録する。

| 種類 | 名前 | 値 |
|---|---|---|
| secret | `SLACK_SERVICE_TOKEN` | 手順 1 のトークン |
| variable | `SLACK_APP_ID` | App の ID。Slack の App の設定の **Basic Information** にある（`A` で始まる） |
| variable | `SLACK_APP_URL` | slack-app の URL。`/slack/events` は付けない |
| variable | `SLACK_APP_NAME` | App の名前を `seiton` から変えているときだけ |

GitHub CLI でも登録できる。`gh secret set` は値を尋ねてくるので、貼り付けて Enter を押す。入力は履歴に残らない。

```bash
gh secret set SLACK_SERVICE_TOKEN
```

```bash
gh variable set SLACK_APP_ID --body A0123456789
gh variable set SLACK_APP_URL --body https://slack-app.example.com
```

### 4. 差分を確かめてから反映する

はじめは `dry_run` を付けて実行する。Slack の設定は変わらない。

```bash
gh workflow run deploy-slack-manifest.yml \
  -f version=sha-0000000000000000000000000000000000000000 -f dry_run=true
```

実行結果の Summary に、今の設定との差分が出る。`-` の行が今の設定、`+` の行が反映した後の設定。

- `_metadata` など、Slack が補う既定値は、変えていなくても `-` の行に出る
- 画面で足した権限や変えた名前が `-` の行に出ていたら、反映すると消える。名前は `SLACK_APP_NAME` で残せる

問題がなければ、`dry_run` を外して実行する。

```bash
gh workflow run deploy-slack-manifest.yml \
  -f version=sha-0000000000000000000000000000000000000000
```

### デプロイに組み込む

seiton の更新もワークフローにしているなら、migration の前にこのジョブを足し、同じ `version` を渡す。権限が変わる更新では、インストールし直すまで新しい機能が動かないので、警告が出ていないかを確かめる。

## 権限が変わったとき

manifest を反映しても、権限は今のトークンに付かない。App をインストールし直すと付く。ワークフローは、権限が変わると「App の権限が変わった」と警告を出す。

1. Slack の App の設定の **Install App** で、**Reinstall to（ワークスペースの名前）** を押して許可する。App の追加に承認が要るワークスペースでは、管理者の承認を待つ
2. **OAuth & Permissions** の **Bot User OAuth Token** が、`SLACK_BOT_TOKEN` に登録した値と同じかを確かめる。ふつうは変わらない。変わっていたら、web・scanner・slack-app の値を入れ替える

## セキュリティの確認

- [ ] サービストークンを読める人と、ワークフローを実行できる人を、必要な人だけにした。このトークンは、発行した人が管理する**すべての App** の設定を変えられる
- [ ] 使えるなら、secret を GitHub の Environment に置き、読めるブランチを絞るか、実行の前に承認を挟むようにした（見本の `environment` の行を有効にする）
- [ ] 発行した人が組織を離れるときの引き継ぎを決めた。人数の多い組織では、発行するための Slack のアカウントを別に用意する
- [ ] 使わなくなったトークンは、`slack auth revoke --token <トークン>` で失効した
- [ ] `version` には、ブランチの名前ではなくコミット SHA を渡している（見本は、それ以外を受け付けない）

## うまく動かないとき

ワークフローは、Slack の API が返したエラーをそのまま表示する。

| 症状 | 確かめること |
|---|---|
| `manifest を取得できない` | 指定した版に `apps/slack-app/manifest.json` があるか。このファイルができる前の版では、[画面で反映する](#画面で反映する) |
| `invalid_auth`・`not_authed`・`token_revoked` | `SLACK_SERVICE_TOKEN` に、手順 1 のトークンをそのまま登録したか。失効していないか |
| `app_not_found`・`no_permission`・`access_denied` | `SLACK_APP_ID` が合っているか。トークンを発行した人が、App の Collaborators に入っているか。App と同じワークスペースで発行したか |
| `invalid_manifest` | 一緒に表示される `errors` の `pointer` が、問題のある項目を指す。`SLACK_APP_URL` が `https://` で始まるか、`SLACK_APP_NAME` が 35 文字を超えていないか |
| `ratelimited` | 1 分ほど待ってから実行し直す。設定の更新は、1 分に 1 回ほどしか呼べない |
| 反映したあと、Slack のボタンを押すとエラーになる | `SLACK_APP_URL` が、slack-app の URL か。web の URL を入れていないか |
| web や scanner のログに `missing_scope` と出る | manifest を反映したあと、[App をインストールし直したか](#権限が変わったとき) |
