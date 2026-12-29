# Google Cloud にデプロイする

seiton を Cloud Run と Cloud SQL で動かす手順。部品の役割や環境変数など、どのクラウドでも同じことは[セルフホスティング](README.md)を参照する。

## 目次

- [構成](#構成)
- [用意するもの](#用意するもの)
- [デプロイする](#デプロイする)
- [外部サービスを接続する](#外部サービスを接続する)
- [Slack をつなぐ](#slack-をつなぐ)
- [更新する](#更新する)
- [バックアップと復元](#バックアップと復元)
- [セキュリティの確認](#セキュリティの確認)
- [うまく動かないとき](#うまく動かないとき)

## 構成

| 部品 | 動かす場所 |
|---|---|
| web・scanner・slack-app | Cloud Run |
| migration | Cloud Run Job |
| DB | Cloud SQL（1 つのインスタンスに DB を 2 つ） |
| 定期実行 | Cloud Scheduler |
| 秘密の値 | Secret Manager |

Cloud Run は使っていない間はインスタンスが 0 になる。Cloud SQL は、使っていない間も料金がかかる。

## 用意するもの

- 課金を有効にした Google Cloud のプロジェクト。権限をまとめて管理できるよう、seiton 専用にする
- そのプロジェクトのオーナー権限と、ログイン済みの [gcloud CLI](https://cloud.google.com/sdk/docs/install)（Cloud Shell でもよい）

## デプロイする

以下のコマンドは、同じ bash で上から順に実行する。macOS などで zsh を使っているときは、先に `bash` を実行して切り替える。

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

# 秘密の値を登録する: add_secret <名前> <値>
add_secret() { printf %s "$2" | gcloud secrets create "$1" --replication-policy=automatic --data-file=-; }
# 部品に秘密の値を読ませる: allow_secret <部品> <名前>
allow_secret() { gcloud secrets add-iam-policy-binding "$2" --role=roles/secretmanager.secretAccessor \
  --member="serviceAccount:seiton-$1@$PROJECT_ID.iam.gserviceaccount.com"; }
```

`VERSION` の選び方は、[イメージと版](README.md#イメージと版)を参照する。

シェルを開き直したときは、このブロックをもう一度実行してから続ける。手順 3 と 4 の途中で切れたときは、その手順の変数（`DB_PASSWORD`・`GOOGLE_CLIENT_ID`）もなくなるので、それぞれの説明に従う。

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

add_secret seiton-database-url "postgresql://seiton:${DB_PASSWORD}@localhost/seiton"
add_secret seiton-credentials-db-url "postgresql://seiton:${DB_PASSWORD}@localhost/seiton_credentials"
```

接続文字列のホストは `localhost` のままでよい。実際の接続先は、このあと設定する `INSTANCE_UNIX_SOCKET` で決まる。

接続文字列を登録する前にシェルが切れたときは、`DB_PASSWORD` を作り直し、`gcloud sql users set-password seiton --instance=seiton --password="$DB_PASSWORD"` で設定してから登録する。

`db-f1-micro` は使わない。接続できる数が 25 しかなく、web（最大 10）・scanner（最大 13）・migration（最大 8）が重なると足りなくなる。

### 4. Google の OAuth クライアントを作る

[Google の OAuth クライアント](README.md#google-の-oauth-クライアント)に沿って、コンソールで作る。リダイレクト URI には、次の出力を入れる。

```bash
echo "$WEB_URL/api/auth/callback/google"
```

作ったら、まずシークレットを登録する。次の 1 行だけを実行し、シークレットを貼り付けて Enter を押す。入力は画面にも履歴にも残らない。

```bash
read -rs GOOGLE_CLIENT_SECRET
```

```bash
add_secret seiton-google-client-secret "$GOOGLE_CLIENT_SECRET"
export GOOGLE_CLIENT_ID=...   # 作ったクライアントの ID
```

クライアントの ID は秘密ではない。シェルが切れたときは、コンソールで確かめて入れ直す。

### 5. 残りの秘密の値を登録する

```bash
add_secret seiton-auth-secret "$(openssl rand -base64 32)"
add_secret seiton-encryption-key "$(openssl rand -base64 32)"
```

`seiton-encryption-key` は、別の場所にも保管する。[なくすと、接続先の認証情報を復号できなくなる](README.md#動かすための条件)。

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
  --max-instances=1 --timeout=3600 --no-allow-unauthenticated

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
    --attempt-deadline=1800s --max-retry-attempts=0
}

schedule drain         '*/2 * * * *' /drain
schedule daily-scan    '0 2 * * *'   /enqueue/daily
schedule daily-notify  '0 9 * * *'   /notify/daily
schedule sync-issues   '*/5 * * * *' /sync/issues
```

それぞれの役割は、[動かすための条件](README.md#動かすための条件)を参照する。GitHub Issues を使わないなら、`sync-issues` は要らない。

スキャンは 1 件で 30 分までかかることがあるため、`--attempt-deadline` は上限の 30 分にしてある。短くすると、終わる前に接続が切れ、スキャンが途中で止まることがある。

### 11. 最初の組織を作る

`$WEB_URL` を開き、`ADMIN_EMAIL` の Google アカウントでログインする。ほかの人の入れ方は、[最初の組織を作る](README.md#最初の組織を作る)を参照する。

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

ほとんどのサービスは、[画面から接続する](README.md#外部サービスを接続する)だけでよい。次の 2 つだけ、運用者の準備が要る。

### Google Cloud のキーレス方式

サービスアカウントキーを預からずに、Google Cloud をスキャンできる。設定しなければ、サービスアカウントキー方式だけになる。

seiton が組織ごとにサービスアカウントを作るため、**それだけを置く専用のプロジェクト**をもう 1 つ用意する。scanner は、このプロジェクトのすべてのサービスアカウントになりすませる。seiton 本体のプロジェクトや、ほかの用途のプロジェクトを使わない。

```bash
export AGENTS_PROJECT_ID=my-seiton-agents
gcloud projects create "$AGENTS_PROJECT_ID"   # 組織やフォルダの下に作るときは --organization / --folder を付ける

gcloud services enable iam.googleapis.com iamcredentials.googleapis.com \
  cloudresourcemanager.googleapis.com --project="$AGENTS_PROJECT_ID"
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

このあと、接続の画面で **キーレス（推奨）** を選べるようになる。設計は [spec-gcp-keyless.md](../../specs/spec-gcp-keyless.md) を参照する。

### AWS

scanner のサービスアカウントで、AWS のロールを引き受ける。長期キーは要らない。

1. [AWS のガイドの「Google Cloud で動かす場合」](../../../apps/web/content/docs/integrations/aws.md#google-cloud-で動かす場合)に沿って、seiton の実行用のロールを AWS に作る。信頼ポリシーの `sub` には、次の数値 ID を入れる

   ```bash
   gcloud iam service-accounts describe "seiton-scanner@$PROJECT_ID.iam.gserviceaccount.com" --format='value(uniqueId)'
   ```

2. そのロールに、スキャン対象のロールへの `sts:AssumeRole` を許可する
3. scanner に設定する

   ```bash
   gcloud run services update seiton-scanner --region="$REGION" \
     --update-env-vars="SCANNER_AWS_CREDENTIAL_SOURCE=gcp-oidc,SCANNER_AWS_RUNTIME_ROLE_ARN=<ロールの ARN>,SCANNER_AWS_OIDC_AUDIENCE=sts.amazonaws.com"
   ```

## Slack をつなぐ

1. [Slack App](README.md#slack-app) に沿って App を作り、2 つの値を控える。manifest には、次の出力をそのまま貼る。使う版の manifest の URL を、これから作る slack-app の URL に変えてある

   ```bash
   curl -fsSL "https://raw.githubusercontent.com/sota1235/seiton/${VERSION#sha-}/apps/slack-app/manifest.json" |
     sed "s|https://slack-app.example.com|https://seiton-slack-app-${PROJECT_NUMBER}.${REGION}.run.app|"
   ```

2. 控えた値を登録する。`read` の行は 1 行だけを実行し、値を貼り付けて Enter を押してから次に進む

   Bot User OAuth Token:

   ```bash
   read -rs SLACK_BOT_TOKEN
   ```

   Signing Secret:

   ```bash
   read -rs SLACK_SIGNING_SECRET
   ```

   ```bash
   add_secret seiton-slack-bot-token "$SLACK_BOT_TOKEN"
   add_secret seiton-slack-signing-secret "$SLACK_SIGNING_SECRET"
   add_secret seiton-internal-api-secret "$(openssl rand -base64 32)"
   ```

3. slack-app をデプロイする

   ```bash
   gcloud iam service-accounts create seiton-slack-app
   for name in web scanner slack-app; do allow_secret "$name" seiton-slack-bot-token; done
   for name in web slack-app; do allow_secret "$name" seiton-internal-api-secret; done
   allow_secret slack-app seiton-slack-signing-secret

   gcloud run deploy seiton-slack-app --region="$REGION" \
     --image="$IMAGES/slack-app:$VERSION" --port=3001 \
     --service-account="seiton-slack-app@$PROJECT_ID.iam.gserviceaccount.com" \
     --set-env-vars="WEB_API_BASE_URL=$WEB_URL" \
     --set-secrets=SLACK_BOT_TOKEN=seiton-slack-bot-token:latest,SLACK_SIGNING_SECRET=seiton-slack-signing-secret:latest,INTERNAL_API_SECRET=seiton-internal-api-secret:latest \
     --max-instances=1 --no-cpu-throttling --allow-unauthenticated
   ```

   `--allow-unauthenticated` は、Slack からのリクエストを受けるためのもの。slack-app は、Slack の署名がないリクエストを拒否する

   `--no-cpu-throttling` は外さない。slack-app は Slack に先に応答してから処理を続けるため、外すと応答のあとに CPU が止まり、モーダルが開かなかったり、登録が失われたりする

4. web と scanner にも設定する

   ```bash
   gcloud run services update seiton-web --region="$REGION" \
     --update-secrets=SLACK_BOT_TOKEN=seiton-slack-bot-token:latest,INTERNAL_API_SECRET=seiton-internal-api-secret:latest
   gcloud run services update seiton-scanner --region="$REGION" \
     --update-secrets=SLACK_BOT_TOKEN=seiton-slack-bot-token:latest
   ```

## 更新する

順番と注意は、[イメージと版](README.md#イメージと版)を参照する。Slack を使っているなら、先に [Slack App の manifest](slack-app-manifest.md#seiton-を更新するとき) が変わっていないかを確かめる。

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

## バックアップと復元

- **DB**: Cloud SQL が毎日自動でバックアップを取る。2 つの DB は同じインスタンスにあるので、まとめて戻る
- **暗号化の鍵**: Secret Manager の `seiton-encryption-key`。これがないと、DB を戻しても接続先の認証情報は使えない。プロジェクトを失ったときに備えて別の場所にも保管し、DB のバックアップとは分けておく

復元すると、**バックアップより後のデータは消える。**

1. 定期実行を止める

   ```bash
   for job in drain daily-scan daily-notify sync-issues; do
     gcloud scheduler jobs pause "seiton-$job" --location="$REGION"
   done
   ```

2. 動いているスキャンが終わるのを待つ。各接続のスキャン履歴に「実行中」がなくなればよい。確かめられないときは、35 分待つ

3. web を外部から開けないようにする

   ```bash
   gcloud run services update seiton-web --region="$REGION" --ingress=internal
   ```

4. 復元する

   ```bash
   gcloud sql backups list --instance=seiton
   ```

   ```bash
   gcloud sql backups restore <バックアップの ID> --restore-instance=seiton
   ```

5. **更新を取り消すとき**は、イメージもバックアップを取ったときの版に戻す。新しい版のままでは、古いスキーマの DB で動かない

   ```bash
   export VERSION=sha-...   # バックアップを取ったときの版

   gcloud run jobs update seiton-migration --region="$REGION" --image="$IMAGES/migration:$VERSION"
   for name in web scanner slack-app; do   # Slack を使わないなら slack-app を外す
     gcloud run services update "seiton-$name" --region="$REGION" --image="$IMAGES/$name:$VERSION"
   done
   ```

6. web と定期実行を元に戻す

   ```bash
   gcloud run services update seiton-web --region="$REGION" --ingress=all
   for job in drain daily-scan daily-notify sync-issues; do
     gcloud scheduler jobs resume "seiton-$job" --location="$REGION"
   done
   ```

## セキュリティの確認

[共通の確認項目](README.md#セキュリティの確認)に加えて、次を確かめる。

- [ ] scanner を認証なしで呼べない。`curl -X POST -o /dev/null -w '%{http_code}\n' "$SCANNER_URL/drain"` が `403` を返す
- [ ] Cloud SQL の承認済みネットワークに、何も登録していない
- [ ] キーレス方式のプロジェクトに、ほかのサービスアカウントを置いていない

## うまく動かないとき

まずログを見る。

```bash
gcloud run services logs read seiton-web --region="$REGION" --limit=50
gcloud run services logs read seiton-scanner --region="$REGION" --limit=50
```

ログインや接続など、どのクラウドでも起きる症状は、[共通の一覧](README.md#うまく動かないとき)にある。

| 症状 | 確かめること |
|---|---|
| デプロイが `Permission denied on secret` で失敗する | 手順 6 の権限を付けたか。付けた直後なら、1〜2 分待ってから実行し直す |
| `--allow-unauthenticated` が効かず、web が `403` を返す | 組織のポリシー（ドメインで制限された共有）で、`allUsers` への公開が禁止されていないか。Cloud Run の IAM 確認を外す `--no-invoker-iam-check` を使うか、組織の管理者に相談する |
| スキャンが「待機中」のまま進まない | Cloud Scheduler の `seiton-drain` が成功しているか。`403` なら手順 9 の `roles/run.invoker` と、`--oidc-token-audience` が `$SCANNER_URL` と一致しているかを見る |
| scanner がメモリ不足で落ちる | `gcloud run services update seiton-scanner --region="$REGION" --memory=1Gi` で増やす |
| `remaining connection slots are reserved` と出る | Cloud SQL の接続数が足りない。`--tier` を上げるか、`DATABASE_POOL_MAX` を減らす |
| しばらく使わなかったあと、Slack のボタンを押してもモーダルが開かない | slack-app か web の起動が、Slack の待つ 3 秒に間に合っていない。両方に `--min-instances=1` を付けて常に動かす（使っていない間も料金がかかる） |
