---
title: AWS インテグレーションのセットアップ
description: 読み取り専用 IAM ロールの作成から seiton への接続までの手順
order: 3
---

# AWS インテグレーションのセットアップ

seiton は読み取り専用の IAM ロールを引き受けて（AssumeRole）AWS に接続し、以下をスキャンしてインベントリに取り込みます。

| スキャン対象 | インベントリでの扱い |
| --- | --- |
| Secrets Manager のシークレット | Location（シークレットの置き場所）として登録 |
| IAM ユーザーのアクセスキー | Credential（鍵そのもの）として登録 |

**AWS の接続では、seiton にアクセスキーを預けません。** GitHub や Google Cloud と違い、預ける秘密情報がないため、接続時に入力するのは IAM ロール ARN とリージョンだけです。どちらも秘密情報ではありません。

## 1. スキャン用の IAM ポリシーを作成する

IAM コンソールの **ポリシー → ポリシーを作成** から、以下の読み取り専用ポリシーを作成します（例: `seiton-scanner-readonly`）。

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "secretsmanager:ListSecrets",
        "iam:ListUsers",
        "iam:ListAccessKeys",
        "iam:GetAccessKeyLastUsed"
      ],
      "Resource": "*"
    }
  ]
}
```

各アクションの用途は以下のとおりです。

| アクション | 用途 |
| --- | --- |
| `secretsmanager:ListSecrets` | シークレットの一覧・タグの取得 |
| `iam:ListUsers` | IAM ユーザーの一覧取得 |
| `iam:ListAccessKeys` | 各ユーザーのアクセスキー一覧取得 |
| `iam:GetAccessKeyLastUsed` | アクセスキーの最終使用日の取得 |

> シークレットの**値**を読む権限（`secretsmanager:GetSecretValue`）は不要です。seiton はシークレットの名前・作成日・タグといったメタデータだけを取得し、値そのものは取得しません。`ReadOnlyAccess` のような広いポリシーは付与しないでください。

## 2. IAM ロールを作成する

作成したポリシーをアタッチしたロールを用意します（例: `seiton-scanner`）。

先に seiton の **Integrations** 画面で AWS の **接続する** をクリックし、表示される **ExternalId** を控えておきます。ExternalId は、どの組織からの接続かを AWS が見分けるための値です。組織ごとに決まっており、秘密情報ではありません。

1. IAM コンソールの **ロール → ロールを作成** を開きます
2. 信頼されたエンティティに、seiton を動かしている実行環境の AWS プリンシパルを指定します
3. 手順 1 で作成したポリシーをアタッチします
4. ロールを作成したら、詳細画面に表示される **ARN**（`arn:aws:iam::123456789012:role/seiton-scanner` 形式）を控えます

信頼ポリシーは、seiton の実行環境が使う認証情報からの `sts:AssumeRole` を、ExternalId が一致するときだけ許可する形になります。

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": { "AWS": "arn:aws:iam::123456789012:user/seiton-runtime" },
      "Action": "sts:AssumeRole",
      "Condition": {
        "StringEquals": { "sts:ExternalId": "seiton の画面に表示された ExternalId" }
      }
    }
  ]
}
```

> `Principal` には、seiton の実行環境が使うプリンシパル（IAM ユーザーまたはロール）を指定します。seiton を自分でホスティングしている場合は、後述の「seiton をセルフホストする場合」で決めたロールの ARN がこれにあたります。

> `Condition` は必ず設定してください。設定していないと、どの組織からの接続かを AWS が確かめられません。

### 接続済みのロールに ExternalId の条件を追加する

ExternalId の表示が追加される前に接続した場合は、ロールの信頼ポリシーに条件がありません。次の手順で追加してください。

1. seiton でインテグレーションの詳細ページを開き、**接続設定** の **ExternalId** を控えます
2. IAM コンソールでロールを開き、**信頼関係 → 信頼ポリシーを編集** から上の例の `Condition` を追加します
3. seiton で **スキャン実行** をクリックし、スキャン履歴に ExternalId の警告が出ないことを確認します

## 3. seiton に接続する

1. seiton の **Integrations** 画面を開き、「利用可能なインテグレーション」の AWS で **接続する** をクリックします
2. **IAM ロール ARN** に、手順 2 で控えた ARN を入力します
3. **リージョン** に、Secrets Manager をスキャンするリージョンを、1 行に 1 つ入力します（例: `ap-northeast-1`）
4. **接続する** をクリックします

接続すると **Integrations** 画面の一覧に行が追加され、行をクリックすると詳細ページが開きます。詳細ページの **接続設定** には「IAM ロール連携（認証キーの預かりなし）」と、入力した **IAM ロール ARN** / **リージョン**、信頼ポリシーに設定する **ExternalId** が表示されます。秘密情報を預からないため、AWS の **認証情報** には設定ボタンがありません。

入力した内容を後から直したい場合は、詳細ページの **接続設定** にある IAM ロール ARN の **編集する** から変更できます。どちらも秘密情報ではないため、現在の値が初期表示されます。

> リージョンを外すと、そのリージョンで検出した Location は次回のスキャンでアーカイブされます。

## スキャンされる範囲

**Secrets Manager は、指定したリージョンだけ** がスキャン対象です。シークレットはリージョンごとに独立しているため、使っているリージョンをすべて指定してください。

一部のリージョンだけ取得に失敗したときは、ほかのリージョンの結果を反映し、スキャン履歴に警告を残します。失敗したリージョンの Location はアーカイブされず、前回の状態のまま残ります。

> これまでリージョンごとに接続を分けていた場合も、そのまま使えます。1 つにまとめるときは、残す接続にリージョンを追加してスキャンしてから、不要な接続を切断してください。Location は接続ごとに登録されるため、まとめた接続では新しい Location になり、切断する接続の Location に設定した Credential との紐付けは引き継がれません。

**IAM ユーザーとアクセスキーはリージョンに依存しません。** アカウント全体のアクセスキーが対象になるため、同じアカウントで複数のインテグレーションを接続すると同じアクセスキーが検出されますが、Credential は重複して作られません。

検出されたアクセスキーは、アクセスキー ID（`AKIA...`）を識別ヒントとして登録します。アクセスキー ID は AWS コンソールにも表示される公開の識別子で、シークレットアクセスキー（対になる秘密の値）は取得も保存もしません。

あわせて最終使用日を取得し、Credential の詳細画面の **最終使用** に表示します。スキャンのたびに更新されるため、「作られたが一度も使われていない鍵」「長期間使われていない鍵」を見分けられます。

> **最終使用** が「利用記録なし」と表示される場合、一度も使われていないか、AWS が記録を開始した 2015 年 4 月 22 日より前にしか使われていないかのいずれかです。`iam:GetAccessKeyLastUsed` の権限が無い場合も同じ表示になります。

AWS でアクセスキーを無効化すると、次回のスキャンで Credential が「失効済み（発行元）」と表示され、**Task** 画面に「発行元で失効」として表示されます。無効化しただけのキーは AWS で有効に戻せるため、使わないキーは AWS で削除してからアーカイブしてください。AWS で有効に戻すと、次回のスキャンで元の表示に戻ります。

> AWS 側でシークレットを削除すると、次回のスキャンで対応する Location もアーカイブされます。一方、アクセスキーを削除しても Credential は自動では消えません。鍵の記録を残すか片付けるかは棚卸しの判断に関わるため、利用者が明示的にアーカイブする運用にしています。

## seiton をセルフホストする場合

ここまでの手順は、seiton に**接続される側**（スキャン対象の AWS アカウント）の設定です。この節は seiton 自体を自分で動かす場合の設定で、接続するだけの場合は読み飛ばして構いません。

### どのプロセスに設定するか

**AWS の認証設定は、スキャンを担当する worker プロセス（scanner）にのみ必要です。**

Integrations 画面の **スキャン実行** ボタンも定期スキャンも、実際のスキャンはすべて scanner worker が実行します（web アプリはスキャンの開始を依頼するだけです）。

| プロセス | 役割 | 設定 |
| --- | --- | --- |
| web アプリ | スキャンの開始依頼のみ | 不要 |
| scanner worker | **スキャン実行** ボタン・定期スキャンの実行 | 必要 |

scanner worker を動かしているサービスアカウントを AWS 側のトラストポリシーで許可してください。

### 認証情報の探し方

seiton は AWS SDK の標準の認証解決に従います。環境変数 → 認証情報ファイル（`~/.aws`）→ OIDC トークンファイル → ECS → EC2 の順に探し、最初に見つかったものを使う仕組みです。そのため多くの環境では、実行環境に応じた設定を入れるだけで動きます。

| 実行環境 | 設定するもの | 長期キー |
| --- | --- | --- |
| Google Cloud（Cloud Run / GCE / GKE） | 後述の 3 つの環境変数 | 不要 |
| Amazon EKS | IRSA を設定する（環境変数は自動で入ります） | 不要 |
| Amazon ECS / EC2 | タスクロール / インスタンスロール | 不要 |
| その他の Kubernetes | `AWS_WEB_IDENTITY_TOKEN_FILE` と `AWS_ROLE_ARN` | 不要 |
| VPS・オンプレミス・ローカル | `AWS_ACCESS_KEY_ID` と `AWS_SECRET_ACCESS_KEY` | **必要** |

### Google Cloud で動かす場合

Google Cloud だけは、認証情報の取得方法が AWS SDK の標準の経路に乗りません。そのため専用の設定を用意しています。サービスアカウントが発行する ID トークンで AWS のロールを引き受けるので、**長期キーを持たずに済みます**。

| 環境変数 | 設定する値 |
| --- | --- |
| `SCANNER_AWS_CREDENTIAL_SOURCE` | `gcp-oidc` |
| `SCANNER_AWS_RUNTIME_ROLE_ARN` | 引き受けるロールの ARN |
| `SCANNER_AWS_OIDC_AUDIENCE` | トラストポリシーの `oaud` と同じ文字列（例: `sts.amazonaws.com`） |

引き受けるロールのトラストポリシーは次の形になります。`accounts.google.com` は AWS の組み込みの ID プロバイダなので、OIDC プロバイダを別途作る必要はありません。

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": { "Federated": "accounts.google.com" },
      "Action": "sts:AssumeRoleWithWebIdentity",
      "Condition": {
        "StringEquals": {
          "accounts.google.com:sub": "102349603585131185281",
          "accounts.google.com:oaud": "sts.amazonaws.com"
        },
        "Null": { "accounts.google.com:oaud": "false" }
      }
    }
  ]
}
```

`sub` には実行環境のサービスアカウントの**数値 ID** を入れます。メールアドレスではない点に注意してください。次のコマンドで確認できます。

```
gcloud iam service-accounts describe <サービスアカウントのメールアドレス> --format='value(uniqueId)'
```

条件キーの名前と、実際に照合されるクレームが一致しない点にも注意が必要です。audience を固定したい場合に使うのは `aud` ではなく **`oaud`** です。

| 条件キー | 実際に照合されるクレーム |
| --- | --- |
| `accounts.google.com:sub` | `sub`（サービスアカウントの数値 ID） |
| `accounts.google.com:aud` | `azp` |
| `accounts.google.com:oaud` | `aud`（指定した audience） |

`SCANNER_AWS_CREDENTIAL_SOURCE` を設定しなければ、上の表にある他の環境と同じ標準の解決にフォールバックします。Google Cloud 以外へ移す場合、この 3 つの環境変数を外すだけで済みます。

## トラブルシューティング

- **スキャンが `AccessDenied` で失敗する** — ロールの信頼ポリシーが seiton の実行環境のプリンシパルを許可しているか、ポリシーが手順 1 のアクションをすべて含んでいるかを確認してください
- **条件を追加したあとにスキャンが `AccessDenied` で失敗する** — 信頼ポリシーの `sts:ExternalId` が、詳細ページの **接続設定** に表示されている **ExternalId** と完全に一致しているかを確認してください
- **「信頼ポリシーに ExternalId の条件がありません」と警告が出る** — 手順 2 の「接続済みのロールに ExternalId の条件を追加する」に沿って条件を追加してください
- **シークレットが 1 件も出ない** — **リージョン** に、対象のシークレットがあるリージョンが入っているかを確認してください。指定していないリージョンはスキャンされません
- **「リージョン … の Secrets Manager 取得に失敗しました」と警告が出る** — リージョン名が正しいか、AWS アカウントでそのリージョンが有効か、組織のポリシー（SCP）でそのリージョンの利用が禁止されていないかを確認してください
- **アクセスキーが出ない** — `iam:ListUsers` と `iam:ListAccessKeys` の両方が必要です。ユーザー一覧が取得できないと、キーの取得まで到達しません
- **最終使用 が更新されない・「利用記録なし」のままになる** — `iam:GetAccessKeyLastUsed` の権限を確認してください。この権限が無くてもアクセスキー自体は検出されますが、スキャン履歴に取得失敗の警告が記録されます。すでに記録済みの日付は消えず、それ以上更新もされません（古い日付のまま止まります）
- **接続時に「AWS の接続設定が不正です」と表示される** — ロール ARN が `arn:aws:iam::<アカウントID>:role/<ロール名>` の形式か（ユーザーの ARN ではないか）、リージョンが `ap-northeast-1` のような形式で 1 行に 1 つずつ入力されているかを確認してください
- **（セルフホスト時）`Could not load credentials from any providers` でスキャンが失敗する** — AWS の認証情報がひとつも見つかっていません。トラストポリシーではなく設定漏れです。scanner worker 側に環境変数が入っているかを確認してください（スキャンはすべて scanner worker が実行するため、web アプリ側の設定は使われません）
- **（セルフホスト時）Google Cloud で `AssumeRoleWithWebIdentity` が `AccessDenied` になる** — トラストポリシーの `sub` がサービスアカウントの数値 ID になっているか、`oaud` が `SCANNER_AWS_OIDC_AUDIENCE` と完全に一致しているかを確認してください。audience を `aud` の側に書いていると一致しません
