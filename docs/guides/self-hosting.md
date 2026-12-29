# セルフホスティング

seiton を自分の環境で動かす人向けの手順。1 台のサーバーに Docker Compose で立てる方法を最初から最後まで説明し、そのあとに Kubernetes や Cloud Run などへ置き換えるときの要点をまとめる。

画面を見てみたいだけなら、DB も設定も要らない[デモ](demo.md#イメージで動かす)がある。コードを変更したい人は、[README](../../README.md#開発環境のセットアップ) の開発環境を使う。

## 目次

- [構成](#構成)
- [用意するもの](#用意するもの)
- [立ち上げる](#立ち上げる)
- [外部サービスを接続する](#外部サービスを接続する)
- [Slack をつなぐ](#slack-をつなぐ)
- [更新する](#更新する)
- [バックアップと復元](#バックアップと復元)
- [Docker Compose 以外で動かす](#docker-compose-以外で動かす)
- [環境変数](#環境変数)
- [セキュリティの確認](#セキュリティの確認)
- [うまく動かないとき](#うまく動かないとき)

## 構成

| 部品 | 役割 | 外部への公開 |
|---|---|---|
| web | 画面と API。スキャンはキューに入れるだけで、実行しない | する |
| scanner | 外部サービスのスキャン、期限の通知、Issue の同期。HTTP で呼ばれたときだけ動く | **しない**（認証がない） |
| 定期実行 | scanner を決まった時刻に呼ぶ。cron など、HTTP を送れるものなら何でもよい | しない |
| migration | DB のマイグレーションと、サービスプリセットの登録。1 回動いて終わる | しない |
| slack-app | Slack のボタンとモーダルを受け取る。任意 | `/slack/events` だけ |
| PostgreSQL 16 | アプリ DB と、接続先の認証情報を暗号化して置く credentials DB の 2 つ | しない |

イメージは GHCR で公開している。`main` に変更が入るたびに、4 つとも同じコミットから作られる。

```
ghcr.io/sota1235/seiton/{web,scanner,migration,slack-app}
```

タグは、最新の `main` と、コミットを固定する `sha-<コミット SHA 40 桁>` の 2 種類がある。バージョン番号のついたリリースはまだない。

## 用意するもの

- Docker と Docker Compose（2.23.1 以降）が動く linux/amd64 のサーバー。arm64 のイメージは公開していないため、arm64 で動かすときは各 `Dockerfile` から自分でビルドする
- サーバーに向けたドメイン名（例: `seiton.example.com`）と、インターネットから届く 80 番・443 番ポート。証明書は Caddy が自動で取る
- Google アカウント。ログインの方法は Google だけなので、使う人全員に要る

閉じたネットワークに置くときは、証明書を別の方法で用意する。Slack のボタンを使うなら、Slack から `/slack/events` へ届く必要がある。

## 立ち上げる

### 1. Google の OAuth クライアントを作る

Google Cloud コンソールの「API とサービス」で OAuth 同意画面を設定し、OAuth クライアント ID を作る。

| 項目 | 値 |
|---|---|
| アプリケーションの種類 | ウェブ アプリケーション |
| 承認済みのリダイレクト URI | `https://seiton.example.com/api/auth/callback/google` |

使う人が全員同じ Google Workspace にいるなら、同意画面のユーザーの種類を「内部」にすると、組織の外の人はログインの手前で止まる。「外部」にしても、招待されていない人は seiton に入れない。

### 2. 設定ファイルを作る

サーバーに空のディレクトリを作り、次の 2 つのファイルを置く。

`compose.yaml`:

```yaml
name: seiton

services:
  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_DB: seiton
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?}
    volumes:
      - postgres_data:/var/lib/postgresql/data
    configs:
      - source: create_credentials_db
        target: /docker-entrypoint-initdb.d/01-credentials-db.sql
    healthcheck:
      # 初期化の途中では TCP で待ち受けないため、-h で初期化が終わったことまで確かめる
      test: ['CMD-SHELL', 'pg_isready -h 127.0.0.1 -U postgres']
      interval: 5s
      timeout: 5s
      retries: 10

  migration:
    image: ghcr.io/sota1235/seiton/migration:${SEITON_VERSION:?}
    restart: 'no'
    environment: &database
      DATABASE_URL: postgresql://postgres:${POSTGRES_PASSWORD:?}@postgres:5432/seiton
      CREDENTIALS_DB_URL: postgresql://postgres:${POSTGRES_PASSWORD:?}@postgres:5432/seiton_credentials
    depends_on:
      postgres:
        condition: service_healthy

  web:
    image: ghcr.io/sota1235/seiton/web:${SEITON_VERSION:?}
    restart: unless-stopped
    environment:
      <<: *database
      AUTH_URL: https://${SEITON_HOST:?}
      AUTH_SECRET: ${AUTH_SECRET:?}
      GOOGLE_CLIENT_ID: ${GOOGLE_CLIENT_ID:?}
      GOOGLE_CLIENT_SECRET: ${GOOGLE_CLIENT_SECRET:?}
      SEITON_ORG_CREATORS: ${SEITON_ORG_CREATORS:?}
      CREDENTIAL_ENCRYPTION_KEY: ${CREDENTIAL_ENCRYPTION_KEY:?}
      SLACK_BOT_TOKEN: ${SLACK_BOT_TOKEN:-}
      INTERNAL_API_SECRET: ${INTERNAL_API_SECRET:-}
    depends_on:
      migration:
        condition: service_completed_successfully

  # 認証がないため、ports を足して公開しないこと
  scanner:
    image: ghcr.io/sota1235/seiton/scanner:${SEITON_VERSION:?}
    restart: unless-stopped
    environment:
      <<: *database
      CREDENTIAL_ENCRYPTION_KEY: ${CREDENTIAL_ENCRYPTION_KEY:?}
      SEITON_WEB_URL: https://${SEITON_HOST:?}
      SLACK_BOT_TOKEN: ${SLACK_BOT_TOKEN:-}
    depends_on:
      migration:
        condition: service_completed_successfully

  scheduler:
    image: alpine:3
    restart: unless-stopped
    command: ['crond', '-f']
    environment:
      TZ: JST-9 # crontab の時刻を日本時間で読む
    configs:
      - source: crontab
        target: /etc/crontabs/root
    depends_on:
      - scanner

  slack-app:
    image: ghcr.io/sota1235/seiton/slack-app:${SEITON_VERSION:?}
    restart: unless-stopped
    profiles: [slack]
    environment:
      SLACK_BOT_TOKEN: ${SLACK_BOT_TOKEN:-}
      SLACK_SIGNING_SECRET: ${SLACK_SIGNING_SECRET:-}
      INTERNAL_API_SECRET: ${INTERNAL_API_SECRET:-}
      WEB_API_BASE_URL: http://web:3000

  caddy:
    image: caddy:2-alpine
    restart: unless-stopped
    ports:
      - '80:80'
      - '443:443'
    volumes:
      - caddy_data:/data
    configs:
      - source: caddyfile
        target: /etc/caddy/Caddyfile
    depends_on:
      - web

configs:
  create_credentials_db:
    content: |
      CREATE DATABASE seiton_credentials;

  crontab:
    content: |
      */2 * * * * wget -q -O /dev/null --post-data= http://scanner:8080/drain
      */5 * * * * wget -q -O /dev/null --post-data= http://scanner:8080/sync/issues
      0 2 * * * wget -q -O /dev/null --post-data= http://scanner:8080/enqueue/daily
      0 9 * * * wget -q -O /dev/null --post-data= http://scanner:8080/notify/daily

  caddyfile:
    content: |
      ${SEITON_HOST:?} {
        # slack-app だけが内部のネットワークから使う API
        respond /api/internal/* 404
        reverse_proxy /slack/events slack-app:3001
        reverse_proxy web:3000
      }

volumes:
  postgres_data:
  caddy_data:
```

`.env`:

```bash
# main は動くたびに中身が変わる。続けて使うときは sha-<コミット SHA 40 桁> で固定する
SEITON_VERSION=main
SEITON_HOST=seiton.example.com

# 手順 1 で作った OAuth クライアント
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=

# 新しい組織を作れる人のメールアドレス（カンマ区切り）。最初の管理者になる人を必ず入れる
SEITON_ORG_CREATORS=admin@example.com

# openssl rand -hex 32（接続文字列に入るため、記号を含めない）
POSTGRES_PASSWORD=
# openssl rand -base64 32（それぞれ別の値にする）
AUTH_SECRET=
CREDENTIAL_ENCRYPTION_KEY=

# Slack をつなぐときだけ
SLACK_BOT_TOKEN=
SLACK_SIGNING_SECRET=
INTERNAL_API_SECRET=
```

`.env` には秘密の値が入るので、`chmod 600 .env` で自分だけが読めるようにする。

> **`CREDENTIAL_ENCRYPTION_KEY` は、サーバーとは別の安全な場所にも保管する。** 接続先の認証情報はこの鍵で暗号化される。なくすと復号できず、すべての接続で認証情報を入力し直すことになる。鍵を入れ替える機能はまだない。

### 3. 起動する

```bash
docker compose up -d
docker compose ps -a
```

`migration` が `Exited (0)` に、ほかが `Up` になれば起動できている。`https://seiton.example.com/api/health` は `{"status":"ok"}` を返す（DB への接続は確かめない）。

### 4. 最初の組織を作る

`SEITON_ORG_CREATORS` に書いた Google アカウントでログインする。組織ができ、その人が管理者になる。

ほかの人は、招待するか、メールアドレスのドメインを許可すると入れる。手順は[参加のしかたと招待](../../apps/web/content/docs/settings/joining.md)を参照する。

### 5. スキャンを確かめる

**Integrations** 画面でサービスを 1 つ接続し、**スキャン実行** を押す。スキャンは次の `/drain` の呼び出しで始まるため、最大で 2 分ほど待つ。待たずに始めるには、手で呼ぶ。

```bash
docker compose exec scheduler wget -q -O - --post-data= http://scanner:8080/drain
```

`{"status":"ok","processed":1,"failed":0,…}` のように、処理した件数が返る。

## 外部サービスを接続する

接続先の認証情報は、環境変数ではなく画面から登録する。必要な権限と手順は、サービスごとのガイドにある。立ち上げた seiton の `/docs` でも読める。

| サービス | ガイド | 運用者の準備 |
|---|---|---|
| GitHub | [github.md](../../apps/web/content/docs/integrations/github.md) | なし |
| GitHub Issues | [github-issues.md](../../apps/web/content/docs/integrations/github-issues.md) | なし |
| Google Cloud | [google-cloud.md](../../apps/web/content/docs/integrations/google-cloud.md) | サービスアカウントキー方式ならなし。キーレス方式は下記 |
| AWS | [aws.md](../../apps/web/content/docs/integrations/aws.md) | **必要**。下記 |
| Cloudflare | [cloudflare.md](../../apps/web/content/docs/integrations/cloudflare.md) | なし |
| 1Password | [1password.md](../../apps/web/content/docs/integrations/1password.md) | なし |
| Claude（Anthropic） | [anthropic.md](../../apps/web/content/docs/integrations/anthropic.md) | なし |
| OpenAI | [openai.md](../../apps/web/content/docs/integrations/openai.md) | なし |
| Devin | [devin.md](../../apps/web/content/docs/integrations/devin.md) | なし |

### AWS

scanner が、スキャン対象のロールを引き受けるための AWS の認証情報を持つ必要がある。web には要らない。動かす場所ごとの設定は、[AWS のガイドの「seiton をセルフホストする場合」](../../apps/web/content/docs/integrations/aws.md#seiton-をセルフホストする場合)を参照する。

EC2 ならインスタンスロールを使う。AWS の外のサーバーなら、`sts:AssumeRole` だけを許可した IAM ユーザーのキーを `.env` に書き、`compose.yaml` の scanner の `environment` に足す。

```yaml
      AWS_ACCESS_KEY_ID: ${AWS_ACCESS_KEY_ID:?}
      AWS_SECRET_ACCESS_KEY: ${AWS_SECRET_ACCESS_KEY:?}
```

### Google Cloud のキーレス方式

`GCP_AGENTS_PROJECT_ID` を設定すると、キーを預からずに接続できる。設定しなければ、サービスアカウントキー方式だけになる。

seiton がサービスアカウントを作るための専用プロジェクトを用意し、次の権限をそのプロジェクトで付ける。web と scanner は Application Default Credentials で認証するため、Google Cloud 上で動かすときに向いている。設計は [spec-gcp-keyless.md](../specs/spec-gcp-keyless.md) を参照する。

| 付ける相手 | ロール |
|---|---|
| web の実行サービスアカウント | `roles/iam.serviceAccountAdmin` |
| scanner の実行サービスアカウント | `roles/iam.serviceAccountTokenCreator` |

### GitHub のチームの取り込み

**Teams** 画面の GitHub との同期だけは、画面の接続とは別に、web の環境変数 `GITHUB_APP_ID`・`GITHUB_APP_PRIVATE_KEY`・`GITHUB_APP_INSTALLATION_ID` を使う。使わなければ設定しなくてよい。

## Slack をつなぐ

期限の通知と、キーの情報の入力を DM で依頼する機能に使う。1 つのデプロイにつなげるワークスペースは 1 つで、同じデプロイの組織はすべてそれを共有する（[ADR 032](../adr/032-one-slack-workspace-per-deployment.md)）。

1. [Slack API の Your Apps](https://api.slack.com/apps) で **Create New App** の **From a manifest** を選び、次の内容を貼る。URL は自分のホスト名に変える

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
       request_url: https://seiton.example.com/slack/events
     socket_mode_enabled: false
   ```

2. App をワークスペースにインストールし、`.env` に次の値を書く

   | 変数 | 値 |
   |---|---|
   | `SLACK_BOT_TOKEN` | **OAuth & Permissions** の Bot User OAuth Token（`xoxb-` で始まる） |
   | `SLACK_SIGNING_SECRET` | **Basic Information** の Signing Secret |
   | `INTERNAL_API_SECRET` | `openssl rand -base64 32` で作る。32 文字以上でなければ動かない |

3. slack-app も含めて起動する

   ```bash
   docker compose --profile slack up -d
   ```

   以後は `.env` に `COMPOSE_PROFILES=slack` を足しておくと、`--profile` を付けなくて済む

通知先のチャンネルは画面で選ぶ。手順は [Slack 通知の設定](../../apps/web/content/docs/settings/slack-notification.md)を参照する。チャンネルへの通知だけなら slack-app は要らず、`SLACK_BOT_TOKEN` を設定すれば web と scanner だけで動く。

## 更新する

1. [バックアップ](#バックアップと復元)を取る。マイグレーションは元に戻せない
2. `.env` の `SEITON_VERSION` を新しい `sha-<コミット SHA 40 桁>` に変える。4 つのイメージは必ず同じ版にそろえる
3. 取得して起動し直す

   ```bash
   docker compose pull
   docker compose up -d
   ```

`up` は、migration が成功してから web と scanner を入れ替える。失敗したときは web と scanner が起動しないので、`docker compose logs migration` で原因を確かめる。

`SEITON_VERSION=main` のままでも `pull` で最新になるが、どの版が動いているか分かりにくく、前の版にも戻しにくい。

前の版に戻すときは、`SEITON_VERSION` を戻すだけでなく、更新の前に取ったバックアップも復元する。

イメージには、このリポジトリの GitHub Actions で作られたことの証明が付いている。確かめるには GitHub CLI を使う。

```bash
gh attestation verify oci://ghcr.io/sota1235/seiton/web:main --repo sota1235/seiton
```

## バックアップと復元

次の 3 つをそろえて保管する。1 つでも欠けると、元の状態に戻せない。

- アプリ DB（`seiton`）
- credentials DB（`seiton_credentials`）
- `.env`（特に `CREDENTIAL_ENCRYPTION_KEY`）。DB のバックアップと同じ場所に置かない。両方が漏れると、接続先の認証情報を復号される

```bash
docker compose exec -T postgres pg_dump -U postgres -Fc seiton > seiton.dump
docker compose exec -T postgres pg_dump -U postgres -Fc seiton_credentials > seiton_credentials.dump
```

復元するときは、DB を作り直してから流し込む。**今のデータは消える。**

```bash
docker compose stop web scanner scheduler
for db in seiton seiton_credentials; do
  docker compose exec -T postgres dropdb -U postgres --if-exists --force "$db"
  docker compose exec -T postgres createdb -U postgres "$db"
  docker compose exec -T postgres pg_restore -U postgres -d "$db" --exit-on-error < "$db.dump"
done
docker compose up -d
```

## Docker Compose 以外で動かす

コンテナと PostgreSQL 16 があれば、どこでも動く。次の条件を守る。

**DB**

- DB を 2 つ用意し、migration の実行ユーザーを両方の所有者にする。スキーマとテーブルを作るため、scanner も起動時にキュー用のスキーマ（`pgboss`）を作る
- 接続は、1 インスタンスあたり web が最大 10、scanner が最大 13 本使う。上限の小さいマネージド DB では、`DATABASE_POOL_MAX` と `CREDENTIALS_DB_POOL_MAX` で減らす
- Cloud SQL に Unix ソケットでつなぐときは、ソケットのディレクトリを `INSTANCE_UNIX_SOCKET` に設定する

**起動の順番**

- migration を 1 回動かし、成功してから web と scanner を出す。Kubernetes なら Job、Cloud Run なら Cloud Run Job にする

**scanner**

- インスタンスは 1 つにする。同時に走る処理を 1 本に保つため
- 認証がないので、内部のネットワークか、プラットフォームの認証（Cloud Run の IAM など）の内側に置く
- 次の 4 つを `POST` で定期的に呼ぶ。Kubernetes なら CronJob、Google Cloud なら Cloud Scheduler を使う

| パス | 間隔 | 内容 |
|---|---|---|
| `/drain` | 2 分ごと | キューにあるスキャンを処理する。**スキャン実行** を押してから始まるまでの待ち時間になる |
| `/enqueue/daily` | 毎日 1 回（例: 2:00） | すべての接続をスキャンする |
| `/notify/daily` | 毎日 1 回（例: 日本時間 9:00） | 期限の近いキーを Slack に通知する。日付と曜日は日本時間で決まる |
| `/sync/issues` | 5 分ごと | GitHub Issues と状態を同期する。使わないなら要らない |

- `/drain` と `/enqueue/daily` は、処理が終わるまで応答を返さない。最大で `SCANNER_DRAIN_MAX_SECONDS`（既定 300 秒）かかるので、呼び出す側のタイムアウトをそれより長くする。時間内に終わらなかった分は、次の呼び出しで続きを処理する
- `/notify/daily` を失敗とみなして自動で呼び直すと、同じ通知が 2 度届くことがある。再試行はしない

**web と slack-app**

- web は 3000 番、slack-app は 3001 番、scanner は 8080 番で待ち受ける。どれも `PORT` で変えられる
- ヘルスチェックのパスは、web が `/api/health`、slack-app が `/health`、scanner が `/healthz`
- TLS はリバースプロキシやロードバランサーで終端する
- web を Cloud IAP で保護するときは、`CLI_IAP_SERVICE_ACCOUNT` と `WEB_API_ID_TOKEN_AUDIENCE` も設定する（[.env.example](../../.env.example)）

## 環境変数

「必須」は、その部品を動かすのに要るもの。空欄は使わない。

| 変数 | web | scanner | migration | slack-app | 内容 |
|---|---|---|---|---|---|
| `DATABASE_URL` | 必須 | 必須 | 必須 | | アプリ DB の接続文字列 |
| `CREDENTIALS_DB_URL` | 必須 | 必須 | 必須 | | credentials DB の接続文字列 |
| `CREDENTIAL_ENCRYPTION_KEY` | 必須 | 必須 | | | 32 バイトの base64。web と scanner で同じ値にする |
| `AUTH_URL` | 必須 | | | | 利用者が開く URL。`NEXTAUTH_URL` だけでは、本番のイメージではログインできない |
| `AUTH_SECRET` | 必須 | | | | セッションの暗号化。変えると全員がログアウトする |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | 必須 | | | | Google の OAuth クライアント |
| `SEITON_ORG_CREATORS` | 必須 | | | | 新しい組織を作れる人。最初の組織ができたあとは、空にしても既存の人はログインできる |
| `SLACK_BOT_TOKEN` | 任意 | 任意 | | 必須 | 設定しなければ、Slack の機能だけが動かない |
| `SLACK_SIGNING_SECRET` | | | | 必須 | Slack からのリクエストの検証 |
| `INTERNAL_API_SECRET` | 任意 | | | 必須 | slack-app が web を呼ぶときの共有の秘密。32 文字以上で、同じ値にする |
| `WEB_API_BASE_URL` | | | | 必須 | slack-app から見た web の URL |
| `SEITON_WEB_URL` | | 任意 | | | Slack の通知に載せるリンクの URL。なければリンクなしで送る |
| `SCANNER_DRAIN_MAX_SECONDS` | | 任意 | | | 1 回の `/drain` の上限の秒数（既定 300） |
| `DATABASE_POOL_MAX` / `CREDENTIALS_DB_POOL_MAX` | 任意 | 任意 | 任意 | | 接続プールの上限（既定 5 / 3） |
| `INSTANCE_UNIX_SOCKET` | 任意 | 任意 | 任意 | | Cloud SQL などの Unix ソケットのディレクトリ |
| `GCP_AGENTS_PROJECT_ID` | 任意 | | | | [Google Cloud のキーレス方式](#google-cloud-のキーレス方式) |
| `GITHUB_APP_ID` ほか | 任意 | | | | [GitHub のチームの取り込み](#github-のチームの取り込み) |
| `AWS_*` / `SCANNER_AWS_*` | | 任意 | | | [AWS](#aws) |

`DEMO_MODE` は設定しない。ログインなしで誰でも閲覧できるようになる。

## セキュリティの確認

seiton はキーの値そのものを保存しないが、どこに何のキーがあるかの一覧と、接続先の認証情報を持つ。公開する前に確かめる。

- [ ] scanner と PostgreSQL のポートを、外部に公開していない
- [ ] `/api/internal/` を、リバースプロキシで外部から遮断している。`INTERNAL_API_SECRET` を知る人は、任意のメンバーとして操作できる
- [ ] `AUTH_SECRET`・`CREDENTIAL_ENCRYPTION_KEY`・`INTERNAL_API_SECRET` を別々に生成した。`.env` はリポジトリに入れない
- [ ] `SEITON_ORG_CREATORS` は、必要な人だけにした
- [ ] 同じデプロイに置く組織は、Slack ワークスペースを共有してよいものだけにした
- [ ] `SEITON_VERSION` をコミット SHA で固定した
- [ ] バックアップからの復元を一度試した

## うまく動かないとき

まずログを見る。

```bash
docker compose logs migration web scanner scheduler
```

| 症状 | 確かめること |
|---|---|
| web のログに `UntrustedHost` と出て、ログインできない | `AUTH_URL` を設定しているか。`NEXTAUTH_URL` では代わりにならない |
| Google の画面で `redirect_uri_mismatch` と出る | OAuth クライアントのリダイレクト URI が、`AUTH_URL` に `/api/auth/callback/google` を足したものと完全に一致しているか |
| 「このアカウントで入れる組織がありません」と出る | 最初の人なら、`SEITON_ORG_CREATORS` にログインしたメールアドレスが入っているか。変えたら `docker compose up -d` で反映する。ほかの人は、招待するかドメインを許可する |
| スキャンが「待機中」のまま進まない | scheduler が動いているか。[手で `/drain` を呼び](#5-スキャンを確かめる)、応答を見る |
| スキャンが復号のエラーで失敗する | web と scanner の `CREDENTIAL_ENCRYPTION_KEY` が同じか。途中で変えていないか |
| 接続を作れず、web のログに `CREDENTIAL_ENCRYPTION_KEY must be 32 bytes` と出る | `openssl rand -base64 32` で作った値を、そのまま入れているか |
| AWS のスキャンが `Could not load credentials from any providers` で失敗する | scanner に [AWS](#aws) の認証情報を渡しているか |
| migration が `password authentication failed` で失敗する | `POSTGRES_PASSWORD` は、DB を最初に作ったときの値しか使われない。あとから変えたときは、DB のユーザーのパスワードも変える |
| Slack の通知が届かない | [Slack 通知の設定の「通知が届かないとき」](../../apps/web/content/docs/settings/slack-notification.md#通知が届かないとき)。`/notify/daily` を手で呼ぶと、結果が返る |
| Slack のボタンを押してもエラーになる | slack-app が起動しているか。Interactivity の Request URL が `/slack/events` で終わっているか |
