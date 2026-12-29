# セルフホスティング

seiton を自分の Google Cloud にデプロイする人向けの手順。公開しているイメージを Cloud Run で動かす。コードのビルドは要らない。

画面を見てみたいだけなら、DB も設定も要らない[デモ](demo.md#イメージで動かす)がある。コードを変更したい人は、[README](../../README.md#開発環境のセットアップ) の開発環境を使う。

## 目次

- [構成](#構成)
- [用意するもの](#用意するもの)
- [デプロイする](#デプロイする)
- [外部サービスを接続する](#外部サービスを接続する)
- [Slack をつなぐ](#slack-をつなぐ)
- [更新する](#更新する)
- [バックアップと復元](#バックアップと復元)
- [環境変数](#環境変数)
- [セキュリティの確認](#セキュリティの確認)
- [うまく動かないとき](#うまく動かないとき)
- [Google Cloud 以外で動かす](#google-cloud-以外で動かす)

## 構成

```
ブラウザ ─────────► web（Cloud Run）───────┐
                      ▲ Internal API        ├─► Cloud SQL（PostgreSQL 16）
Slack ────► slack-app（Cloud Run・任意）    │    ・アプリ DB
Cloud Scheduler ──► scanner（Cloud Run）────┤    ・credentials DB
デプロイのとき ───► migration（Job）────────┘
```

| 部品 | 動かす場所 | 役割 | 公開 |
|---|---|---|---|
| web | Cloud Run | 画面と API。スキャンはキューに入れるだけで、実行しない | する |
| scanner | Cloud Run | 外部サービスのスキャン、期限の通知、Issue の同期。呼ばれたときだけ動く | **しない** |
| migration | Cloud Run Job | DB のマイグレーションと、サービスプリセットの登録 | しない |
| slack-app | Cloud Run | Slack のボタンとモーダルを受け取る。任意 | する |
| DB | Cloud SQL | アプリ DB と、接続先の認証情報を暗号化して置く credentials DB | しない |
| 定期実行 | Cloud Scheduler | scanner を決まった時刻に呼ぶ | — |
| 秘密の値 | Secret Manager | 接続文字列や暗号化の鍵 | — |

Cloud Run は使っていない間はインスタンスが 0 になる。Cloud SQL は、使っていない間も料金がかかる。

## 用意するもの

- 課金を有効にした Google Cloud のプロジェクト。権限をまとめて管理できるよう、seiton 専用にする
- そのプロジェクトのオーナー権限と、ログイン済みの [gcloud CLI](https://cloud.google.com/sdk/docs/install)（Cloud Shell でもよい）
- Google アカウント。ログインの方法は Google だけなので、使う人全員に要る

## デプロイする

以下のコマンドは、同じシェル（bash か zsh）で上から順に実行する。

### 1. 変数を決める

```bash
export PROJECT_ID=my-seiton            # 自分のプロジェクト ID
export REGION=asia-northeast1
export VERSION=sha-0000000000000000000000000000000000000000   # 使う版（下記）
export ADMIN_EMAIL=admin@example.com   # 最初の管理者になる人の Google アカウント

gcloud config set project "$PROJECT_ID"
export PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
export WEB_URL="https://seiton-web-${PROJECT_NUMBER}.${REGION}.run.app"
export SCANNER_URL="https://seiton-scanner-${PROJECT_NUMBER}.${REGION}.run.app"
export SQL_INSTANCE="${PROJECT_ID}:${REGION}:seiton"
export IMAGES=ghcr.io/sota1235/seiton
```

`VERSION` は `sha-` に、[main のコミット](https://github.com/sota1235/seiton/commits/main)の SHA 40 桁を続けたもの。バージョン番号のついたリリースはまだない。`main` というタグもあるが、中身が変わり続けるため使わない。

シェルを開き直したときは、このブロックをもう一度実行する。

### 2. API を有効にする

```bash
gcloud services enable run.googleapis.com sqladmin.googleapis.com \
  secretmanager.googleapis.com cloudscheduler.googleapis.com iam.googleapis.com
```

### 3. Cloud SQL を作る

作成には数分かかる。

```bash
gcloud sql instances create seiton \
  --database-version=POSTGRES_16 --edition=enterprise --tier=db-g1-small \
  --region="$REGION" --backup-start-time=18:00 --enable-point-in-time-recovery \
  --deletion-protection

gcloud sql databases create seiton --instance=seiton
gcloud sql databases create seiton_credentials --instance=seiton

DB_PASSWORD=$(openssl rand -hex 32)
gcloud sql users create seiton --instance=seiton --password="$DB_PASSWORD"
```

`db-f1-micro` は使わない。接続できる数が 25 しかなく、web（最大 10）・scanner（最大 13）・migration（最大 8）が重なると足りなくなる。

### 4. Google の OAuth クライアントを作る

[Google Auth Platform](https://console.cloud.google.com/auth/clients) で同意画面を設定し、クライアントを作る。この手順はコンソールで行う。

| 項目 | 値 |
|---|---|
| アプリケーションの種類 | ウェブ アプリケーション |
| 承認済みのリダイレクト URI | `echo "$WEB_URL/api/auth/callback/google"` の出力 |

使う人が全員同じ Google Workspace にいるなら、対象を「内部」にすると、組織の外の人はログインの手前で止まる。「外部」にしても、招待されていない人は seiton に入れない。

```bash
export GOOGLE_CLIENT_ID=...       # 作ったクライアントの ID
read -rs GOOGLE_CLIENT_SECRET     # シークレットを貼り付けて Enter（画面と履歴に残らない）
```

### 5. 秘密の値を登録する

```bash
add_secret() { printf %s "$2" | gcloud secrets create "$1" --replication-policy=automatic --data-file=-; }

add_secret seiton-database-url "postgresql://seiton:${DB_PASSWORD}@localhost/seiton"
add_secret seiton-credentials-db-url "postgresql://seiton:${DB_PASSWORD}@localhost/seiton_credentials"
add_secret seiton-auth-secret "$(openssl rand -base64 32)"
add_secret seiton-encryption-key "$(openssl rand -base64 32)"
add_secret seiton-google-client-secret "$GOOGLE_CLIENT_SECRET"
```

接続文字列のホストは `localhost` のままでよい。実際の接続先は、このあと設定する `INSTANCE_UNIX_SOCKET` で決まる。

> **`seiton-encryption-key` を消さない・変えない。** 接続先の認証情報はこの鍵で暗号化される。なくすと復号できず、すべての接続で認証情報を入力し直すことになる。鍵を入れ替える機能はまだない。

### 6. サービスアカウントを作る

部品ごとに分け、必要な秘密の値だけを読めるようにする。

```bash
for name in web scanner migration scheduler; do
  gcloud iam service-accounts create "seiton-$name"
done

for name in web scanner migration; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --condition=None --quiet \
    --member="serviceAccount:seiton-$name@$PROJECT_ID.iam.gserviceaccount.com" \
    --role=roles/cloudsql.client
done

allow_secret() { gcloud secrets add-iam-policy-binding "$2" --role=roles/secretmanager.secretAccessor \
  --member="serviceAccount:seiton-$1@$PROJECT_ID.iam.gserviceaccount.com"; }

for name in web scanner migration; do
  allow_secret "$name" seiton-database-url
  allow_secret "$name" seiton-credentials-db-url
done
allow_secret web seiton-encryption-key
allow_secret scanner seiton-encryption-key
allow_secret web seiton-auth-secret
allow_secret web seiton-google-client-secret
```

作った直後は権限が行き渡っておらず、次の手順が権限のエラーで失敗することがある。1〜2 分待ってから実行し直す。

### 7. migration を実行する

```bash
gcloud run jobs create seiton-migration --region="$REGION" \
  --image="$IMAGES/migration:$VERSION" \
  --service-account="seiton-migration@$PROJECT_ID.iam.gserviceaccount.com" \
  --set-cloudsql-instances="$SQL_INSTANCE" \
  --set-env-vars="INSTANCE_UNIX_SOCKET=/cloudsql/$SQL_INSTANCE" \
  --set-secrets=DATABASE_URL=seiton-database-url:latest,CREDENTIALS_DB_URL=seiton-credentials-db-url:latest \
  --max-retries=0

gcloud run jobs execute seiton-migration --region="$REGION" --wait
```

web と scanner は、これが成功してから出す。

### 8. web をデプロイする

```bash
gcloud run deploy seiton-web --region="$REGION" \
  --image="$IMAGES/web:$VERSION" --port=3000 \
  --service-account="seiton-web@$PROJECT_ID.iam.gserviceaccount.com" \
  --add-cloudsql-instances="$SQL_INSTANCE" \
  --set-env-vars="^;^INSTANCE_UNIX_SOCKET=/cloudsql/$SQL_INSTANCE;AUTH_URL=$WEB_URL;GOOGLE_CLIENT_ID=$GOOGLE_CLIENT_ID;SEITON_ORG_CREATORS=$ADMIN_EMAIL" \
  --set-secrets=DATABASE_URL=seiton-database-url:latest,CREDENTIALS_DB_URL=seiton-credentials-db-url:latest,AUTH_SECRET=seiton-auth-secret:latest,GOOGLE_CLIENT_SECRET=seiton-google-client-secret:latest,CREDENTIAL_ENCRYPTION_KEY=seiton-encryption-key:latest \
  --max-instances=1 --allow-unauthenticated

curl "$WEB_URL/api/health"
```

`{"status":"ok"}` が返れば起動している（DB への接続は確かめない）。`--allow-unauthenticated` は、ログイン画面を開けるようにするためのもの。画面と API は seiton のログインで守られる。

### 9. scanner をデプロイする

scanner 自身には認証がない。**必ず `--no-allow-unauthenticated` にして**、Cloud Scheduler のサービスアカウントだけが呼べるようにする。

```bash
gcloud run deploy seiton-scanner --region="$REGION" \
  --image="$IMAGES/scanner:$VERSION" --port=8080 \
  --service-account="seiton-scanner@$PROJECT_ID.iam.gserviceaccount.com" \
  --add-cloudsql-instances="$SQL_INSTANCE" \
  --set-env-vars="INSTANCE_UNIX_SOCKET=/cloudsql/$SQL_INSTANCE,SEITON_WEB_URL=$WEB_URL" \
  --set-secrets=DATABASE_URL=seiton-database-url:latest,CREDENTIALS_DB_URL=seiton-credentials-db-url:latest,CREDENTIAL_ENCRYPTION_KEY=seiton-encryption-key:latest \
  --max-instances=1 --timeout=600 --no-allow-unauthenticated

gcloud run services add-iam-policy-binding seiton-scanner --region="$REGION" \
  --member="serviceAccount:seiton-scheduler@$PROJECT_ID.iam.gserviceaccount.com" \
  --role=roles/run.invoker
```

`--max-instances` は 1 から増やさない。同時に走る処理を 1 本に保つため。

### 10. 定期実行を設定する

```bash
schedule() {
  gcloud scheduler jobs create http "seiton-$1" --location="$REGION" \
    --schedule="$2" --time-zone=Asia/Tokyo --uri="$SCANNER_URL$3" --http-method=POST \
    --oidc-service-account-email="seiton-scheduler@$PROJECT_ID.iam.gserviceaccount.com" \
    --oidc-token-audience="$SCANNER_URL" \
    --attempt-deadline=320s --max-retry-attempts=0
}

schedule drain         '*/2 * * * *' /drain
schedule daily-scan    '0 2 * * *'   /enqueue/daily
schedule daily-notify  '0 9 * * *'   /notify/daily
schedule sync-issues   '*/5 * * * *' /sync/issues
```

| パス | 内容 |
|---|---|
| `/drain` | キューにあるスキャンを処理する。この間隔が、**スキャン実行** を押してから始まるまでの待ち時間になる |
| `/enqueue/daily` | すべての接続をスキャンする |
| `/notify/daily` | 期限の近いキーを Slack に通知する。日付と曜日は日本時間で決まる。再試行すると同じ通知が 2 度届くことがある |
| `/sync/issues` | GitHub Issues と状態を同期する。使わないなら要らない |

スキャンの処理は 1 回の呼び出しで最大 300 秒（`SCANNER_DRAIN_MAX_SECONDS`）続き、残りは次の呼び出しで処理する。`--attempt-deadline` は、これより長くしておく。

### 11. 最初の組織を作る

`$WEB_URL` を開き、`ADMIN_EMAIL` の Google アカウントでログインする。組織ができ、その人が管理者になる。

ほかの人は、招待するか、メールアドレスのドメインを許可すると入れる。手順は[参加のしかたと招待](../../apps/web/content/docs/settings/joining.md)を参照する。

### 12. スキャンを確かめる

**Integrations** 画面でサービスを 1 つ接続し、**スキャン実行** を押す。最大で 2 分ほど待つとスキャンが始まる。待たずに始めるには、手で呼ぶ。

```bash
gcloud scheduler jobs run seiton-drain --location="$REGION"
```

### 独自ドメインを使う

Cloud Run の前にロードバランサーを置くなどして、[ドメインを割り当てる](https://cloud.google.com/run/docs/mapping-custom-domains)。そのあと、次の 3 つを新しい URL に変える。

- OAuth クライアントのリダイレクト URI
- web の `AUTH_URL`
- scanner の `SEITON_WEB_URL`

## 外部サービスを接続する

接続先の認証情報は、環境変数ではなく画面から登録する。必要な権限と手順は、サービスごとのガイドにある。デプロイした seiton の `/docs` でも読める。

| サービス | ガイド | 運用者の準備 |
|---|---|---|
| GitHub | [github.md](../../apps/web/content/docs/integrations/github.md) | なし |
| GitHub Issues | [github-issues.md](../../apps/web/content/docs/integrations/github-issues.md) | なし |
| Google Cloud | [google-cloud.md](../../apps/web/content/docs/integrations/google-cloud.md) | キーレス方式を使うなら[必要](#google-cloud-のキーレス方式) |
| AWS | [aws.md](../../apps/web/content/docs/integrations/aws.md) | [必要](#aws) |
| Cloudflare | [cloudflare.md](../../apps/web/content/docs/integrations/cloudflare.md) | なし |
| 1Password | [1password.md](../../apps/web/content/docs/integrations/1password.md) | なし |
| Claude（Anthropic） | [anthropic.md](../../apps/web/content/docs/integrations/anthropic.md) | なし |
| OpenAI | [openai.md](../../apps/web/content/docs/integrations/openai.md) | なし |
| Devin | [devin.md](../../apps/web/content/docs/integrations/devin.md) | なし |

### Google Cloud のキーレス方式

サービスアカウントキーを預からずに、Google Cloud をスキャンできる。設定しなければ、サービスアカウントキー方式だけになる。

seiton が組織ごとにサービスアカウントを作るため、**それだけを置く専用のプロジェクト**をもう 1 つ用意する。scanner は、このプロジェクトのすべてのサービスアカウントになりすませる。seiton 本体のプロジェクトや、ほかの用途のプロジェクトを使わない。

```bash
export AGENTS_PROJECT_ID=my-seiton-agents
gcloud projects create "$AGENTS_PROJECT_ID"   # 組織やフォルダの下に作るときは --organization / --folder を付ける

gcloud services enable iam.googleapis.com iamcredentials.googleapis.com --project="$AGENTS_PROJECT_ID"
gcloud services enable iamcredentials.googleapis.com --project="$PROJECT_ID"

gcloud projects add-iam-policy-binding "$AGENTS_PROJECT_ID" --condition=None \
  --member="serviceAccount:seiton-web@$PROJECT_ID.iam.gserviceaccount.com" \
  --role=roles/iam.serviceAccountAdmin
gcloud projects add-iam-policy-binding "$AGENTS_PROJECT_ID" --condition=None \
  --member="serviceAccount:seiton-scanner@$PROJECT_ID.iam.gserviceaccount.com" \
  --role=roles/iam.serviceAccountTokenCreator

gcloud run services update seiton-web --region="$REGION" \
  --update-env-vars="GCP_AGENTS_PROJECT_ID=$AGENTS_PROJECT_ID"
```

このあと、接続の画面で **キーレス（推奨）** を選べるようになる。設計は [spec-gcp-keyless.md](../specs/spec-gcp-keyless.md) を参照する。

### AWS

scanner のサービスアカウントで、AWS のロールを引き受ける。長期キーは要らない。

1. [AWS のガイドの「Google Cloud で動かす場合」](../../apps/web/content/docs/integrations/aws.md#google-cloud-で動かす場合)に沿って、seiton の実行用のロールを AWS に作る。信頼ポリシーの `sub` には、次の数値 ID を入れる

   ```bash
   gcloud iam service-accounts describe "seiton-scanner@$PROJECT_ID.iam.gserviceaccount.com" --format='value(uniqueId)'
   ```

2. そのロールに、スキャン対象のロールへの `sts:AssumeRole` を許可する
3. scanner に設定する

   ```bash
   gcloud run services update seiton-scanner --region="$REGION" \
     --update-env-vars="SCANNER_AWS_CREDENTIAL_SOURCE=gcp-oidc,SCANNER_AWS_RUNTIME_ROLE_ARN=<ロールの ARN>,SCANNER_AWS_OIDC_AUDIENCE=sts.amazonaws.com"
   ```

### GitHub のチームの取り込み

**Teams** 画面の GitHub との同期だけは、画面の接続とは別に、web の環境変数 `GITHUB_APP_ID`・`GITHUB_APP_PRIVATE_KEY`・`GITHUB_APP_INSTALLATION_ID` を使う。使わなければ設定しなくてよい。秘密鍵は Secret Manager に置く。

## Slack をつなぐ

期限の通知と、キーの情報の入力を DM で依頼する機能に使う。1 つのデプロイにつなげるワークスペースは 1 つで、同じデプロイの組織はすべてそれを共有する（[ADR 032](../adr/032-one-slack-workspace-per-deployment.md)）。

1. [Slack API の Your Apps](https://api.slack.com/apps) で **Create New App** の **From a manifest** を選び、次の内容を貼る。`request_url` は、`echo "https://seiton-slack-app-${PROJECT_NUMBER}.${REGION}.run.app/slack/events"` の出力に変える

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
       request_url: https://seiton-slack-app-000000000000.asia-northeast1.run.app/slack/events
     socket_mode_enabled: false
   ```

2. App をワークスペースにインストールし、2 つの値を控える。**OAuth & Permissions** の Bot User OAuth Token（`xoxb-` で始まる）と、**Basic Information** の Signing Secret

3. 秘密の値を登録し、slack-app をデプロイする（`add_secret` と `allow_secret` は、手順 5 と 6 で定義したもの）

   ```bash
   read -rs SLACK_BOT_TOKEN        # 貼り付けて Enter
   read -rs SLACK_SIGNING_SECRET   # 貼り付けて Enter

   add_secret seiton-slack-bot-token "$SLACK_BOT_TOKEN"
   add_secret seiton-slack-signing-secret "$SLACK_SIGNING_SECRET"
   add_secret seiton-internal-api-secret "$(openssl rand -base64 32)"

   gcloud iam service-accounts create seiton-slack-app
   for name in web scanner slack-app; do allow_secret "$name" seiton-slack-bot-token; done
   for name in web slack-app; do allow_secret "$name" seiton-internal-api-secret; done
   allow_secret slack-app seiton-slack-signing-secret

   gcloud run deploy seiton-slack-app --region="$REGION" \
     --image="$IMAGES/slack-app:$VERSION" --port=3001 \
     --service-account="seiton-slack-app@$PROJECT_ID.iam.gserviceaccount.com" \
     --set-env-vars="WEB_API_BASE_URL=$WEB_URL" \
     --set-secrets=SLACK_BOT_TOKEN=seiton-slack-bot-token:latest,SLACK_SIGNING_SECRET=seiton-slack-signing-secret:latest,INTERNAL_API_SECRET=seiton-internal-api-secret:latest \
     --max-instances=1 --allow-unauthenticated
   ```

   `--allow-unauthenticated` は、Slack からのリクエストを受けるためのもの。slack-app は、Slack の署名がないリクエストを拒否する

4. web と scanner にも設定する

   ```bash
   gcloud run services update seiton-web --region="$REGION" \
     --update-secrets=SLACK_BOT_TOKEN=seiton-slack-bot-token:latest,INTERNAL_API_SECRET=seiton-internal-api-secret:latest
   gcloud run services update seiton-scanner --region="$REGION" \
     --update-secrets=SLACK_BOT_TOKEN=seiton-slack-bot-token:latest
   ```

通知先のチャンネルは画面で選ぶ。手順は [Slack 通知の設定](../../apps/web/content/docs/settings/slack-notification.md)を参照する。通知だけなら slack-app と `INTERNAL_API_SECRET` は要らず、`SLACK_BOT_TOKEN` だけで動く。

## 更新する

4 つのイメージは必ず同じ版にそろえ、migration を先に実行する。

```bash
export VERSION=sha-...   # 新しい版

# マイグレーションは元に戻せないため、先にバックアップを取る
gcloud sql backups create --instance=seiton --description="before $VERSION"

gcloud run jobs update seiton-migration --region="$REGION" --image="$IMAGES/migration:$VERSION" &&
gcloud run jobs execute seiton-migration --region="$REGION" --wait &&
for name in web scanner slack-app; do   # Slack を使わないなら slack-app を外す
  gcloud run services update "seiton-$name" --region="$REGION" --image="$IMAGES/$name:$VERSION"
done
```

環境変数と秘密の値は、前の設定が引き継がれる。

前の版に戻すときは、イメージを戻すだけでなく、更新の前に取ったバックアップも復元する。

イメージには、このリポジトリの GitHub Actions で作られたことの証明が付いている。確かめるには GitHub CLI を使う。

```bash
gh attestation verify "oci://$IMAGES/web:$VERSION" --repo sota1235/seiton
```

## バックアップと復元

- **DB**: Cloud SQL が毎日自動でバックアップを取る。2 つの DB は同じインスタンスにあるので、まとめて戻る
- **暗号化の鍵**: Secret Manager の `seiton-encryption-key`。これがないと、DB を戻しても接続先の認証情報は使えない。プロジェクトを失ったときに備えて別の場所にも保管し、DB のバックアップとは分けておく

復元すると、**バックアップより後のデータは消える。** 書き込みが混ざらないよう、先に定期実行を止める。

```bash
for job in drain daily-scan daily-notify sync-issues; do
  gcloud scheduler jobs pause "seiton-$job" --location="$REGION"
done

gcloud sql backups list --instance=seiton
gcloud sql backups restore <バックアップの ID> --restore-instance=seiton

for job in drain daily-scan daily-notify sync-issues; do
  gcloud scheduler jobs resume "seiton-$job" --location="$REGION"
done
```

## 環境変数

「必須」は、その部品を動かすのに要るもの。空欄は使わない。

| 変数 | web | scanner | migration | slack-app | 内容 |
|---|---|---|---|---|---|
| `DATABASE_URL` | 必須 | 必須 | 必須 | | アプリ DB の接続文字列 |
| `CREDENTIALS_DB_URL` | 必須 | 必須 | 必須 | | credentials DB の接続文字列 |
| `INSTANCE_UNIX_SOCKET` | 必須 | 必須 | 必須 | | Cloud SQL のソケットのディレクトリ。TCP でつなぐなら設定しない |
| `CREDENTIAL_ENCRYPTION_KEY` | 必須 | 必須 | | | 32 バイトの base64。web と scanner で同じ値にする |
| `AUTH_URL` | 必須 | | | | 利用者が開く URL。`NEXTAUTH_URL` だけでは、公開しているイメージではログインできない |
| `AUTH_SECRET` | 必須 | | | | セッションの暗号化。変えると全員がログアウトする |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | 必須 | | | | Google の OAuth クライアント |
| `SEITON_ORG_CREATORS` | 必須 | | | | 新しい組織を作れる人（カンマ区切り）。最初の組織ができたあとは、空にしても既存の人はログインできる |
| `SLACK_BOT_TOKEN` | 任意 | 任意 | | 必須 | 設定しなければ、Slack の機能だけが動かない |
| `SLACK_SIGNING_SECRET` | | | | 必須 | Slack からのリクエストの検証 |
| `INTERNAL_API_SECRET` | 任意 | | | 必須 | slack-app が web を呼ぶときの共有の秘密。32 文字以上で、同じ値にする |
| `WEB_API_BASE_URL` | | | | 必須 | slack-app から見た web の URL |
| `SEITON_WEB_URL` | | 任意 | | | Slack の通知に載せるリンクの URL。なければリンクなしで送る |
| `SCANNER_DRAIN_MAX_SECONDS` | | 任意 | | | 1 回の `/drain` の上限の秒数（既定 300） |
| `DATABASE_POOL_MAX` / `CREDENTIALS_DB_POOL_MAX` | 任意 | 任意 | 任意 | | 接続プールの上限（既定 5 / 3） |
| `GCP_AGENTS_PROJECT_ID` | 任意 | | | | [Google Cloud のキーレス方式](#google-cloud-のキーレス方式) |
| `GITHUB_APP_ID` ほか | 任意 | | | | [GitHub のチームの取り込み](#github-のチームの取り込み) |
| `SCANNER_AWS_*` | | 任意 | | | [AWS](#aws) |

`DEMO_MODE` は設定しない。ログインなしで誰でも閲覧できるようになる。

web を IAP で保護するときの変数は、[.env.example](../../.env.example) を参照する。

## セキュリティの確認

seiton はキーの値そのものを保存しないが、どこに何のキーがあるかの一覧と、接続先の認証情報を持つ。使い始める前に確かめる。

- [ ] scanner を認証なしで呼べない。`curl -X POST -o /dev/null -w '%{http_code}\n' "$SCANNER_URL/drain"` が `403` を返す
- [ ] Cloud SQL の承認済みネットワークに、何も登録していない
- [ ] Secret Manager を読める人を、必要な人だけにした。特に `seiton-internal-api-secret` を知る人は、任意のメンバーとして操作できる
- [ ] `SEITON_ORG_CREATORS` は、必要な人だけにした
- [ ] 同じデプロイに置く組織は、Slack ワークスペースを共有してよいものだけにした
- [ ] キーレス方式のプロジェクトに、ほかのサービスアカウントを置いていない
- [ ] バックアップからの復元を一度試した

## うまく動かないとき

まずログを見る。

```bash
gcloud run services logs read seiton-web --region="$REGION" --limit=50
gcloud run services logs read seiton-scanner --region="$REGION" --limit=50
```

| 症状 | 確かめること |
|---|---|
| デプロイが `Permission denied on secret` で失敗する | 手順 6 の権限を付けたか。付けた直後なら、1〜2 分待ってから実行し直す |
| `--allow-unauthenticated` が効かず、web が `403` を返す | 組織のポリシー（ドメインで制限された共有）で、`allUsers` への公開が禁止されていないか。Cloud Run の IAM 確認を外す `--no-invoker-iam-check` を使うか、組織の管理者に相談する |
| web のログに `UntrustedHost` と出て、ログインできない | `AUTH_URL` を設定しているか。`NEXTAUTH_URL` では代わりにならない |
| Google の画面で `redirect_uri_mismatch` と出る | OAuth クライアントのリダイレクト URI が、`AUTH_URL` に `/api/auth/callback/google` を足したものと完全に一致しているか |
| 「このアカウントで入れる組織がありません」と出る | 最初の人なら、`SEITON_ORG_CREATORS` にログインしたメールアドレスが入っているか。ほかの人は、招待するかドメインを許可する |
| スキャンが「待機中」のまま進まない | Cloud Scheduler の `seiton-drain` が成功しているか。`403` なら手順 9 の `roles/run.invoker` と、`--oidc-token-audience` が `$SCANNER_URL` と一致しているかを見る |
| scanner がメモリ不足で落ちる | `gcloud run services update seiton-scanner --region="$REGION" --memory=1Gi` で増やす |
| `remaining connection slots are reserved` と出る | Cloud SQL の接続数が足りない。`--tier` を上げるか、`DATABASE_POOL_MAX` を減らす |
| 接続を作れず、web のログに `CREDENTIAL_ENCRYPTION_KEY must be 32 bytes` と出る | `openssl rand -base64 32` で作った値を、そのまま登録したか |
| AWS のスキャンが失敗する | [AWS のガイドのトラブルシューティング](../../apps/web/content/docs/integrations/aws.md#トラブルシューティング) |
| Slack の通知が届かない | [Slack 通知の設定の「通知が届かないとき」](../../apps/web/content/docs/settings/slack-notification.md#通知が届かないとき) |
| Slack のボタンを押すとエラーになる | Request URL が slack-app の URL で、`/slack/events` で終わっているか |

## Google Cloud 以外で動かす

コンテナと PostgreSQL 16 があれば、ほかの環境でも動く。次の条件を守る。

- DB を 2 つ用意し、接続するユーザーを両方の所有者にする。`INSTANCE_UNIX_SOCKET` は設定しない
- migration を 1 回実行し、成功してから web と scanner を出す
- scanner は 1 インスタンスにし、外部から届かない場所に置く。手順 10 の 4 つのパスを、cron などから `POST` で呼ぶ
- web と slack-app は HTTPS で公開する。`/api/internal/` は、できればリバースプロキシで外部から遮断する
- 待ち受けるポートは、web が 3000、slack-app が 3001、scanner が 8080。`PORT` で変えられる
- 公開しているイメージは linux/amd64 だけ
