# セルフホスティング

seiton を自分のクラウドにデプロイする人向けのガイド。公開しているイメージを動かすので、コードのビルドは要らない。

このページには、どのクラウドでも同じことを書く。デプロイの手順は、クラウドごとのページにある。

| 環境 | 手順 |
|---|---|
| Google Cloud（Cloud Run・Cloud SQL） | [google-cloud.md](google-cloud.md) |
| AWS | 準備中 |
| そのほか | 手順はない。[動かすための条件](#動かすための条件)を満たせば動く |

画面を見てみたいだけなら、DB も設定も要らない[デモ](../demo.md#イメージで動かす)がある。コードを変更したい人は、[README](../../../README.md#開発環境のセットアップ) の開発環境を使う。

## 目次

- [構成](#構成)
- [イメージと版](#イメージと版)
- [動かすための条件](#動かすための条件)
- [Google の OAuth クライアント](#google-の-oauth-クライアント)
- [最初の組織を作る](#最初の組織を作る)
- [外部サービスを接続する](#外部サービスを接続する)
- [Slack App](#slack-app)
- [環境変数](#環境変数)
- [セキュリティの確認](#セキュリティの確認)
- [うまく動かないとき](#うまく動かないとき)
- [対応するクラウドを増やすとき](#対応するクラウドを増やすとき)

## 構成

```
ブラウザ ─────────► web ────────────┐
                      ▲ Internal API  ├─► PostgreSQL 16
Slack ────► slack-app（任意）         │    ・アプリ DB
定期実行 ─────────► scanner ─────────┤    ・credentials DB
デプロイのとき ───► migration ───────┘
```

| 部品 | 役割 | 公開 |
|---|---|---|
| web | 画面と API。スキャンはキューに入れるだけで、実行しない | する |
| scanner | 外部サービスのスキャン、期限の通知、Issue の同期。HTTP で呼ばれたときだけ動く | **しない**（認証がない） |
| migration | DB のマイグレーションと、サービスプリセットの登録。1 回動いて終わる | しない |
| slack-app | Slack のボタンとモーダルを受け取る。任意 | する |
| DB | アプリ DB と、接続先の認証情報を暗号化して置く credentials DB | しない |
| 定期実行 | scanner を決まった時刻に呼ぶ | — |

## イメージと版

イメージは GHCR で公開している。`main` に変更が入るたびに、4 つとも同じコミットから作られる。linux/amd64 だけに対応する。

```
ghcr.io/sota1235/seiton/{web,scanner,migration,slack-app}:sha-<コミット SHA 40 桁>
```

使う版は、[main のコミット](https://github.com/sota1235/seiton/commits/main)から選ぶ。バージョン番号のついたリリースはまだない。`main` というタグもあるが、中身が変わり続けるため使わない。

**4 つのイメージは、必ず同じ版にそろえる。** 更新するときは、次の順に行う。

1. DB のバックアップを取る。マイグレーションは元に戻せない
2. 新しい版の migration を実行する
3. 成功したら、web・scanner・slack-app を新しい版に入れ替える

前の版に戻すときは、イメージを戻すだけでなく、更新の前に取ったバックアップも復元する。

イメージには、このリポジトリの GitHub Actions で作られたことの証明が付いている。確かめるには GitHub CLI を使う。

```bash
gh attestation verify oci://ghcr.io/sota1235/seiton/web:sha-<コミット SHA 40 桁> --repo sota1235/seiton
```

## 動かすための条件

クラウドごとの手順は、この条件を満たすように作ってある。手順のない環境で動かすときや、構成を変えるときに確かめる。

**DB**

- DB を 2 つ用意し、接続するユーザーを両方の所有者にする。migration と scanner がスキーマを作るため
- 接続は、web が最大 10、scanner が最大 13、migration が最大 8 使う。合計が DB の上限を超えないようにする

**web・slack-app**

- HTTPS で公開する。web は `Strict-Transport-Security`（1 年）を返す。HTTPS で一度開いたブラウザは、同じホスト名に以後 HTTP で接続しない。ポートは区別されないため、同じホスト名の別のポートで HTTP のサービスを動かしているなら、ホスト名を分ける
- 待ち受けるポートは、web が 3000、slack-app が 3001。`PORT` で変えられる
- ヘルスチェックのパスは、web が `/api/health`、slack-app が `/health`。どちらも DB への接続は確かめない

**scanner**

- 外部から呼べないようにする。クラウドの認証の内側か、内部のネットワークに置く
- インスタンスは 1 つにする。同時に走る処理を 1 本に保つため
- 待ち受けるポートは 8080。`PORT` で変えられる。ヘルスチェックのパスは `/healthz`
- 次の 4 つを、定期的に `POST` で呼ぶ

| パス | 間隔 | 内容 |
|---|---|---|
| `/drain` | 2 分ごと | キューにあるスキャンを処理する。この間隔が、**スキャン実行** を押してから始まるまでの待ち時間になる |
| `/enqueue/daily` | 毎日 1 回（例: 2:00） | すべての接続をスキャンする |
| `/notify/daily` | 毎日 1 回（例: 日本時間 9:00） | 期限の近いキーを Slack に通知する。日付と曜日は日本時間で決まる |
| `/sync/issues` | 5 分ごと | GitHub Issues と状態を同期する。使わないなら要らない |

- 応答は、スキャンの処理が終わるまで返らない。始めてから 300 秒（`SCANNER_DRAIN_MAX_SECONDS`）を過ぎると新しいスキャンを始めず、残りは次の呼び出しに回す。ただし、始まっているスキャンは終わるまで続ける。1 件が 25 分を超えると打ち切って失敗にし、あとで自動的にやり直す。呼び出す側と実行環境のタイムアウトは、30 分以上にする
- スキャンを打ち切ると、scanner は応答を返したあと、終了コード 1 で終了する。応答を待ったまま残った処理を、確実に止めるため。終了したら起動し直すようにする（Cloud Run は次の呼び出しで起動する）
- 失敗しても自動で呼び直さない。`/notify/daily` を呼び直すと、同じ通知が 2 度届くことがある

**暗号化の鍵**

> **`CREDENTIAL_ENCRYPTION_KEY` を消さない・変えない。** 接続先の認証情報はこの鍵で暗号化される。なくすと復号できず、すべての接続で認証情報を入力し直すことになる。鍵を入れ替える機能はまだない。DB のバックアップとは別の場所にも保管する。

## Google の OAuth クライアント

ログインの方法は Google だけなので、**どのクラウドで動かすときも要る**。使う人全員に Google アカウントが要る。ログインは 7 日間有効で、過ぎるとログインし直しになる。

[Google Auth Platform](https://console.cloud.google.com/auth/clients) で同意画面を設定し、クライアントを作る。

| 項目 | 値 |
|---|---|
| アプリケーションの種類 | ウェブ アプリケーション |
| 承認済みのリダイレクト URI | `<web の URL>/api/auth/callback/google` |

使う人が全員同じ Google Workspace にいるなら、対象を「内部」にすると、組織の外の人はログインの手前で止まる。「外部」にしても、招待されていない人は seiton に入れない。

「外部」のアプリは、はじめは「テスト中」になっていて、登録したテストユーザーしかログインできない。アプリを公開して「本番環境」にするか、使う人をテストユーザーに登録する。

## 最初の組織を作る

`SEITON_ORG_CREATORS` に書いた Google アカウントで web にログインする。組織ができ、その人が管理者になる。

ほかの人は、招待するか、メールアドレスのドメインを許可すると入れる。手順は[参加のしかたと招待](../../../apps/web/content/docs/settings/joining.md)を参照する。

## 外部サービスを接続する

接続先の認証情報は、環境変数ではなく画面から登録する。必要な権限と手順は、サービスごとのガイドにある。デプロイした seiton の `/docs` でも読める。

| サービス | ガイド | 運用者の準備 |
|---|---|---|
| GitHub | [github.md](../../../apps/web/content/docs/integrations/github.md) | なし |
| GitHub Issues | [github-issues.md](../../../apps/web/content/docs/integrations/github-issues.md) | なし |
| Google Cloud | [google-cloud.md](../../../apps/web/content/docs/integrations/google-cloud.md) | キーレス方式を使うなら必要。クラウドごとの手順を参照 |
| AWS | [aws.md](../../../apps/web/content/docs/integrations/aws.md) | 必要。クラウドごとの手順を参照 |
| Cloudflare | [cloudflare.md](../../../apps/web/content/docs/integrations/cloudflare.md) | なし |
| 1Password | [1password.md](../../../apps/web/content/docs/integrations/1password.md) | なし |
| Claude（Anthropic） | [anthropic.md](../../../apps/web/content/docs/integrations/anthropic.md) | なし |
| OpenAI | [openai.md](../../../apps/web/content/docs/integrations/openai.md) | なし |
| Devin | [devin.md](../../../apps/web/content/docs/integrations/devin.md) | なし |

ここでの AWS と Google Cloud は**スキャンする対象**で、seiton を動かす場所とは関係がない。Google Cloud で動かしていても、AWS をスキャンできる。

### GitHub のチームの取り込み

**Teams** 画面の GitHub との同期だけは、画面の接続とは別に、web の環境変数 `GITHUB_APP_ID`・`GITHUB_APP_PRIVATE_KEY`・`GITHUB_APP_INSTALLATION_ID` を使う。使わなければ設定しなくてよい。

この設定はデプロイに 1 つで、**同じデプロイのすべての組織が共有する**。どの組織の管理者も、その GitHub のチームの名前と説明を見て、取り込める。

## Slack App

期限の通知と、キーの情報の入力を DM で依頼する機能に使う。1 つのデプロイにつなげるワークスペースは 1 つで、同じデプロイの組織はすべてそれを共有する（[ADR 032](../../adr/032-one-slack-workspace-per-deployment.md)）。

1. [Slack API の Your Apps](https://api.slack.com/apps) で **Create New App** の **From a manifest** を選び、次の内容を貼る。`request_url` は、slack-app の URL に `/slack/events` を足したものに変える

   ```yaml
   display_information:
     name: seiton
   features:
     bot_user:
       display_name: seiton
   oauth_config:
     scopes:
       bot:
         - chat:write
         - im:write
         - users:read
         - users:read.email
         - channels:read
         - channels:join
         - groups:read
   settings:
     interactivity:
       is_enabled: true
       request_url: https://slack-app.example.com/slack/events
     socket_mode_enabled: false
   ```

2. App をワークスペースにインストールし、2 つの値を控える

   | 値 | 場所 | 設定する変数 |
   |---|---|---|
   | Bot User OAuth Token（`xoxb-` で始まる） | **OAuth & Permissions** | `SLACK_BOT_TOKEN` |
   | Signing Secret | **Basic Information** | `SLACK_SIGNING_SECRET` |

3. クラウドごとの手順に沿って slack-app をデプロイし、web と scanner にも設定する

通知先のチャンネルは画面で選ぶ。手順は [Slack 通知の設定](../../../apps/web/content/docs/settings/slack-notification.md)を参照する。

**通知だけを使うとき**は、`SLACK_BOT_TOKEN` を scanner だけに設定し、slack-app はデプロイしない。web に設定すると、入力の依頼も送れるようになるが、slack-app がないので、届いた DM のボタンが動かない。web に設定しないときは、管理者が画面でチャンネル ID を入力し、Slack でそのチャンネルに App を招待しておく。

## 環境変数

「必須」は、その部品を動かすのに要るもの。空欄は使わない。

| 変数 | web | scanner | migration | slack-app | 内容 |
|---|---|---|---|---|---|
| `DATABASE_URL` | 必須 | 必須 | 必須 | | アプリ DB の接続文字列 |
| `CREDENTIALS_DB_URL` | 必須 | 必須 | 必須 | | credentials DB の接続文字列 |
| `INSTANCE_UNIX_SOCKET` | 任意 | 任意 | 任意 | | DB に Unix ソケットでつなぐときの、ソケットのディレクトリ。Cloud SQL で使う |
| `CREDENTIAL_ENCRYPTION_KEY` | 必須 | 必須 | | | 32 バイトの base64。web と scanner で同じ値にする |
| `AUTH_URL` | 必須 | | | | 利用者が開く URL。`NEXTAUTH_URL` だけでは、公開しているイメージではログインできない |
| `AUTH_SECRET` | 必須 | | | | セッションの暗号化。変えると全員がログアウトする |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | 必須 | | | | Google の OAuth クライアント |
| `SEITON_ORG_CREATORS` | 必須 | | | | 新しい組織を作れる人（カンマ区切り）。最初の組織ができたあとは、空にしても既存の人はログインできる |
| `SLACK_BOT_TOKEN` | 任意 | 任意 | | 必須 | 設定しなければ、Slack の機能だけが動かない。通知だけを使うときは scanner だけに設定する（[Slack App](#slack-app)） |
| `SLACK_SIGNING_SECRET` | | | | 必須 | Slack からのリクエストの検証 |
| `INTERNAL_API_SECRET` | 任意 | | | 必須 | slack-app が web を呼ぶときの共有の秘密。32 文字以上で、同じ値にする |
| `WEB_API_BASE_URL` | | | | 必須 | slack-app から見た web の URL |
| `SEITON_WEB_URL` | | 任意 | | | Slack の通知に載せるリンクの URL。なければリンクなしで送る |
| `SCANNER_DRAIN_MAX_SECONDS` | | 任意 | | | 1 回の `/drain` で、新しいスキャンを始める上限の秒数（既定 300）。正の数でなければ、既定の値を使う |
| `DATABASE_POOL_MAX` / `CREDENTIALS_DB_POOL_MAX` | 任意 | 任意 | 任意 | | 接続プールの上限（既定 5 / 3） |
| `GCP_AGENTS_PROJECT_ID` | 任意 | | | | Google Cloud をキーレス方式でスキャンするときに使う（[手順](google-cloud.md#google-cloud-のキーレス方式)） |
| `GITHUB_APP_ID` ほか | 任意 | | | | [GitHub のチームの取り込み](#github-のチームの取り込み) |
| `SCANNER_AWS_*` | | 任意 | | | Google Cloud で動かし、AWS をスキャンするときに使う（[手順](google-cloud.md#aws)） |

`DEMO_MODE` は設定しない。ログインなしで誰でも閲覧できるようになる。

web を IAP で保護するときの変数は、[.env.example](../../../.env.example) を参照する。

## セキュリティの確認

seiton はキーの値そのものを保存しないが、どこに何のキーがあるかの一覧と、接続先の認証情報を持つ。使い始める前に確かめる。クラウドごとの手順にも、確認する項目がある。

- [ ] scanner を認証なしで呼べず、DB に外部から接続できない
- [ ] `AUTH_SECRET`・`CREDENTIAL_ENCRYPTION_KEY`・`INTERNAL_API_SECRET` を別々に生成し、読める人を必要な人だけにした。`INTERNAL_API_SECRET` を知る人は、任意のメンバーとして操作できる
- [ ] web の前にリバースプロキシを置くなら、`/api/internal/` を外部から遮断した。slack-app からは届くようにする
- [ ] `SEITON_ORG_CREATORS` は、必要な人だけにした
- [ ] 同じデプロイに置く組織は、Slack ワークスペースと、GitHub のチームの取り込みを使うならその GitHub の組織を、共有してよいものだけにした
- [ ] バックアップからの復元を一度試した

## うまく動かないとき

クラウドに固有の症状は、クラウドごとの手順にある。

| 症状 | 確かめること |
|---|---|
| web のログに `UntrustedHost` と出て、ログインできない | `AUTH_URL` を設定しているか。`NEXTAUTH_URL` では代わりにならない |
| Google の画面で `redirect_uri_mismatch` と出る | OAuth クライアントのリダイレクト URI が、`AUTH_URL` に `/api/auth/callback/google` を足したものと完全に一致しているか |
| Google の画面で `access_denied` と出る | 同意画面が「外部」で「テスト中」のままになっていないか（[Google の OAuth クライアント](#google-の-oauth-クライアント)） |
| 「このアカウントで入れる組織がありません」と出る | 最初の人なら、`SEITON_ORG_CREATORS` にログインしたメールアドレスが入っているか。ほかの人は、招待するかドメインを許可する |
| 接続を作れず、web のログに `CREDENTIAL_ENCRYPTION_KEY must be 32 bytes` と出る | `openssl rand -base64 32` で作った値を、そのまま登録したか |
| AWS のスキャンが失敗する | [AWS のガイドのトラブルシューティング](../../../apps/web/content/docs/integrations/aws.md#トラブルシューティング) |
| Slack の通知が届かない | [Slack 通知の設定の「通知が届かないとき」](../../../apps/web/content/docs/settings/slack-notification.md#通知が届かないとき) |
| Slack のボタンを押すとエラーになる | Request URL が slack-app の URL で、`/slack/events` で終わっているか |
| スキャンが「待機中」のまま進まない | 定期実行が `/drain` を呼べているか。scanner のログも見る |
| scanner が終了コード 1 で終了する | スキャンを 25 分で打ち切ったあとの動作で、ログに `A scan job exceeded its time limit` と出る。打ち切ったスキャンは自動でやり直す。繰り返すなら、スキャン履歴で「失敗」になった接続を確かめる |
| スキャンが復号のエラーで失敗する | web と scanner の `CREDENTIAL_ENCRYPTION_KEY` が同じか。途中で変えていないか |

## 対応するクラウドを増やすとき

- このディレクトリに 1 ページ足し（AWS なら `aws.md`）、冒頭の表からリンクする
- 見出しは [google-cloud.md](google-cloud.md) にそろえる（構成・用意するもの・デプロイする・外部サービスを接続する・Slack をつなぐ・更新する・バックアップと復元・セキュリティの確認・うまく動かないとき）
- どのクラウドでも同じことはこのページに書き、クラウドのページからはリンクする。値や一覧を写さない
