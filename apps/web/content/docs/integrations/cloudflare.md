---
title: Cloudflare インテグレーションのセットアップ
description: API トークンの作成から seiton への接続までの手順
order: 4
---

# Cloudflare インテグレーションのセットアップ

seiton は API トークンで Cloudflare アカウントに接続し、以下をスキャンしてインベントリに取り込みます。

- Workers の各スクリプトに設定されたシークレット（Workers Secret）
- アカウントで発行された Account API Token

シークレットやトークンの**値そのものは取得されません**。Cloudflare の API はシークレット名やトークンのメタデータ（名前・状態・有効期限・最終使用日時など）のみを返します。

接続には **API トークン** と **Account ID** の 2 つの値が必要です。

## 1. スキャン用の API トークンを作成する

ユーザーに紐付かない **Account API Token** の作成を推奨します（作成したユーザーの退職・権限変更の影響を受けません）。

1. [Cloudflare ダッシュボード](https://dash.cloudflare.com/)で対象アカウントを開き、**Manage Account → Account API Tokens** を開きます
2. **Create Token → Custom token** を選びます
3. トークン名（例: `seiton-scanner`）を入力し、**Permissions** に以下の 2 つを追加します

| スコープ | 権限 | アクセスレベル | 用途 |
| --- | --- | --- | --- |
| Account | Account API Tokens | Read | Account API Token の一覧取得 |
| Account | Workers Scripts | Read | Workers スクリプトとシークレット名の一覧取得 |

4. **Continue to summary → Create Token** で作成すると、トークンの値が表示されます。**この値は再表示できません**。この場でコピーしてください

> ユーザーに紐付く API トークン（**My Profile → API Tokens** から作成するもの）でも同じ権限を付与すれば接続できます。

## 2. Account ID を確認する

Cloudflare ダッシュボードで対象アカウントを開いたときの URL（`https://dash.cloudflare.com/<Account ID>`）、または各ゾーンの **Overview** ページ右側の **API** セクションに表示される 32 文字の英数字です。

## 3. seiton に接続する

1. seiton の **Integrations** 画面を開き、「利用可能なインテグレーション」の Cloudflare で **接続する** をクリックします
2. **API トークン** に、作成したトークンの値を貼り付けます
3. **Account ID** に、確認した 32 文字の英数字を入力します
4. **作成する** をクリックします

> 預けた API トークンは暗号化して保管され、値そのものを後から表示することはできません。また seiton 自身のインベントリにも自動登録され、他の NHI と同じように棚卸し対象として管理されます。

## スキャン結果の見え方

- Workers の各シークレットは **Workers Secret** タイプの Location として登録されます
- アカウントの Account API Token は **Account API Token** タイプの Credential として登録されます（seiton に預けたトークン自身は除外され、二重登録されません。トークン自身の特定に一時的に失敗した回は、二重登録を避けるためトークンの取り込み自体を見送り、次回のスキャンで取り込みます）
- 同じアカウントに複数の Cloudflare インテグレーションを接続している場合、他のインテグレーションが預けているトークンはスキャンの除外対象にならず、Credential として登録されます
- Cloudflare 側で削除されたシークレットは、次回のスキャンで Location がアーカイブされます。トークンの Credential は自動では片付きません（アーカイブの判断は棚卸しで行ってください）

## トークンの有効期限

有効期限のある Account API Token は、Credential の詳細画面に **有効期限** が表示されます。期限まで 30 日以内になると **Task** 画面に「期限が近い」、期限を過ぎると「有効期限切れ」として表示されます。

## トークンの最終使用

Cloudflare から取得した Account API Token の最終使用日時を、Credential の詳細画面の **最終使用** に表示します。スキャンのたびに更新されるため、長期間使われていないトークンを探す手がかりになります。

> 「利用記録なし」と表示される場合でも、未使用とは限りません。Cloudflare が使用記録を返さなかったときも同じ表示になります。また、seiton に預けたトークン自身の最終使用日時は取得しません。トークンを無効にする前に、Cloudflare のダッシュボードでも確認してください。

## トラブルシューティング

- **「API トークンの形式が正しくありません」と表示されて接続できない** — トークンの値の貼り付けが途中で崩れています。API トークンを作成し直して、表示された値をそのままコピーしてください
- **「Global API Key は使用できません」と表示されて接続できない** — API トークンではなく Global API Key を貼り付けています。手順 1 のとおり API トークンを作成して、その値を貼り付けてください
- **Account API Token がスキャン結果に出ない** — トークンに **Account API Tokens / Read** 権限が付与されているか確認してください。権限が不足している場合、トークンの一覧はスキャン結果から欠落しますが、スキャン自体は継続されます
- **スキャンが「Workers シークレットの取得が対象の全スクリプト（…）で失敗しました」で失敗する** — トークンに **Workers Scripts / Read** 権限が付与されているか、トークンが失効していないかを確認してください
