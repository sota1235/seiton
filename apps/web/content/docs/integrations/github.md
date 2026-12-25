---
title: GitHub インテグレーションのセットアップ
description: GitHub App の作成から seiton への接続までの手順
order: 1
---

# GitHub インテグレーションのセットアップ

seiton は GitHub App として Organization に接続し、以下をスキャンしてインベントリに取り込みます。

- Organization Secrets
- Repository Secrets
- Environment Secrets
- Deploy Key

接続した Organization のチームを seiton のチームとして取り込むこともできます（任意。このページの「GitHub のチームを取り込む」を参照）。

接続には **App ID**・**Private Key（.pem）**・**Installation ID** の 3 つの値が必要です。このページの手順に沿って GitHub App を作成し、値を取得してください。

## 1. GitHub App を作成する

1. スキャン対象の Organization の設定画面から **Settings → Developer settings → GitHub Apps → New GitHub App** を開きます（URL: `https://github.com/organizations/<組織名>/settings/apps/new`）
2. **GitHub App name** に任意の名前を入力します（例: `seiton-scanner-myorg`）。GitHub 全体で一意である必要があります
3. **Homepage URL** は必須項目のため、組織のサイト等の任意の URL を入力します
4. **Webhook** セクションの **Active** のチェックを外します。seiton は Webhook を受信しません
5. 次節の権限を設定します
6. **Where can this GitHub App be installed?** は **Only on this account** のままにします
7. **Create GitHub App** をクリックします

## 2. 権限（Permissions）を設定する

スキャンに必要なのは読み取り権限のみです。以下を **Read-only** で付与してください。

| 区分 | 権限 | アクセス | 用途 |
| --- | --- | --- | --- |
| Repository permissions | Secrets | Read-only | Repository / Environment Secrets の一覧取得 |
| Repository permissions | Environments | Read-only | Environment の一覧取得 |
| Repository permissions | Administration | Read-only | Deploy Key の一覧取得 |
| Repository permissions | Metadata | Read-only | リポジトリ一覧の取得（自動で付与されます） |
| Organization permissions | Secrets | Read-only | Organization Secrets の一覧取得 |
| Organization permissions | Members | Read-only | チームの一覧取得（**GitHub から同期** を使う場合のみ） |

**Members** はスキャンには使いません。GitHub のチームを取り込まない場合は付与しなくて構いません。

> 権限が不足していても接続自体は成功しますが、該当リソースはスキャン結果に含まれません（スキャンはエラーを記録して続行します）。あとから App の設定で権限を追加した場合は、Organization 側で権限リクエストの承認が必要です。

## 3. App ID を控える

作成直後に表示される App の設定画面（**General**）の冒頭に **App ID** が表示されます。この数値を控えてください。

## 4. Private Key を生成する

1. 同じ設定画面の **Private keys** セクションで **Generate a private key** をクリックします
2. `.pem` ファイルがダウンロードされます。**このファイルは再ダウンロードできません**。安全な場所に保管してください

## 5. App をインストールして Installation ID を確認する

1. App 設定画面の **Install App** タブから、スキャン対象の Organization に **Install** します
2. リポジトリの範囲は **All repositories** を推奨します（**Only select repositories** の場合、選択したリポジトリだけがスキャン対象になります）
3. インストール後に表示される設定ページの URL を確認します: `https://github.com/organizations/<組織名>/settings/installations/<数値>`
4. URL 末尾の数値が **Installation ID** です

## 6. seiton に接続する

1. seiton の **Integrations** 画面を開き、「利用可能なインテグレーション」の GitHub で **接続する** をクリックします
2. 控えた **App ID**・**Installation ID** を入力します
3. **Private Key** にはダウンロードした `.pem` ファイルの内容全文（`-----BEGIN RSA PRIVATE KEY-----` から `-----END RSA PRIVATE KEY-----` まで）を貼り付けます
4. **作成する** をクリックします

接続すると初回スキャンを実行できるようになります。**Integrations** 画面の一覧に追加された行の **スキャン実行** から手動で開始してください（行をクリックして開く詳細ページからも実行できます）。スキャンはバックグラウンドで実行され、完了すると一覧と詳細ページの最終スキャン日時が更新されます。以降は毎日の定期スキャンでも自動的に取り込まれます。

> 預けた認証情報（GitHub App の Private Key）は seiton 自身のインベントリにも自動登録され、他の NHI と同じように棚卸し対象として管理されます。

## GitHub のチームを取り込む

接続した Organization のチームを、seiton のチームとして取り込めます。取り込むのはチームの名前と説明だけで、メンバーは取り込みません。この操作は管理者のみ実行できます。

1. GitHub App の **Organization permissions** で **Members** を **Read-only** にします。権限をあとから追加した場合は、Organization 側で権限リクエストの承認が必要です
2. seiton の **Teams** 画面を開き、**GitHub から同期** をクリックします
3. 取得されたチームの一覧を確認し、**すべて同期** または **選択して同期** を選びます
4. **N件を同期する**（N は同期するチームの数）をクリックします

同じ名前のチームが seiton に既にある場合は、上書きせずにスキップします。GitHub インテグレーションを複数接続している場合は、すべての Organization のチームがまとめて表示されます。

チームは、この組織が接続している GitHub インテグレーションの認証情報を使って取得します。GitHub インテグレーションを接続していない組織では利用できません。

## トラブルシューティング

- **「秘密鍵の本文が壊れています」「秘密鍵をパースできません」などと表示されて接続できない** — `.pem` の全文が貼り付けられているか確認してください。コピーの過程で改行がスペースに化けている場合は自動修復されるため、多くの場合は BEGIN / END 行の欠落や本文の欠けが原因です。メッセージが「途中で切れている可能性があります」の場合は貼り付けが途中で切れています
- **特定のリポジトリの Secrets がスキャン結果に出ない** — App のインストール対象リポジトリと、権限（上表）を確認してください
- **GitHub から同期 で「GitHub インテグレーションが接続されていません」と表示される** — このページの手順で GitHub を接続してください。切断済みのインテグレーションは使われません
- **GitHub から同期 で「GitHub App に、チームを読み取る権限がありません」と表示される** — GitHub App の **Organization permissions** で **Members** を **Read-only** にし、Organization 側で権限リクエストを承認してください
- **GitHub から同期 で「認証情報で GitHub に接続できませんでした」と表示される** — **App ID**・**Installation ID**・**Private Key** の組み合わせが正しいか確認し、詳細ページの **接続設定** から認証情報を設定し直してください
