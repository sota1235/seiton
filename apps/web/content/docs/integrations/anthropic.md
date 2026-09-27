---
title: Claude インテグレーションのセットアップ
description: Admin API Key の発行から seiton への接続までの手順
order: 5
---

# Claude インテグレーションのセットアップ

seiton は Admin API Key で Anthropic の組織に接続し、Claude Console で発行された **API キー**の一覧をインベントリに取り込みます。

キーの**値そのものは取得されません**。Admin API はキーの名前・部分的なヒント（`sk-ant-api03-R2D...igAA` のような形式）・状態（有効 / 無効 / アーカイブ済み）・所属ワークスペースのみを返します。

他のインテグレーションと異なり、Claude の API キーは**発行元での状態も同期されます**。Claude Console でキーを無効化・アーカイブすると、次回のスキャンで seiton 側の Credential が「失効済み（発行元）」として表示され、要対応の Task に載ります。

## 利用できない環境

Admin API は組織（Organization）単位の機能で、以下では利用できません。

- 個人アカウント（Organization に所属していない Claude Console のアカウント）
- Claude for Enterprise
- Claude Platform on AWS

## 1. Admin API Key を発行する

Admin API Key を発行できるのは、Anthropic 組織の **Admin** ロールを持つユーザーのみです。

1. [Claude Console](https://console.anthropic.com/) にサインインし、**Settings → Admin keys** を開きます
2. **Create Admin API Key** をクリックし、名前（例: `seiton-scanner`）を入力して作成します
3. 作成すると `sk-ant-admin` で始まるキーの値が表示されます。**この値は再表示できません**。この場でコピーしてください

> Admin API Key は組織のメンバー・ワークスペース・API キーを操作できる**最高権限級のキー**です。seiton はキーの一覧取得にしか使いませんが、預ける前に組織の管理者と共有の可否を確認してください。seiton がキーを新規発行・無効化することはありません。

## 2. seiton に接続する

1. seiton の **Integrations** 画面を開き、「利用可能なインテグレーション」の Claude で **接続する** をクリックします
2. **Admin API Key** に、発行したキーの値を貼り付けます
3. **作成する** をクリックします

> 預けた Admin API Key は暗号化して保管され、値そのものを後から表示することはできません。また seiton 自身のインベントリにも **Admin API Key** タイプの Credential として自動登録され、他の NHI と同じように棚卸し対象として管理されます。

## スキャン結果の見え方

- 組織の API キーは **API Key** タイプの Credential として登録されます。名前と用途には Claude Console で付けたキーの名前が入り（名前は初回登録時のみ。以後のスキャンでは上書きされません。[Credential / Location の手動登録](/docs/inventory/manual-registration) の「Credential の名前」を参照）、所属ワークスペースの名前は **権限情報** の **詳細情報** に記録されます
- 無効化・アーカイブ済みのキーも取り込まれ、発行元の状態が Credential の表示ステータス（「失効済み（発行元）」）に反映されます。有効に戻すと次回のスキャンで表示も戻ります
- Location は作成されません。API キーがどこに設置されているかは Admin API からは分からないため、設置先は手動で紐付けてください
- 発行元に存在すると確認できているキーは seiton 側でアーカイブできません。先に Claude Console でキーを無効化またはアーカイブし、次回のスキャンで状態が反映されてからアーカイブしてください
- seiton に同じキーを手動登録していた場合（識別ヒントが Claude Console の表示と一致するもの）は、二重登録せずに同期対象として引き取ります

## トラブルシューティング

- **「Admin API Key の形式が正しくありません」と表示されて接続できない** — キーの値の貼り付けが途中で崩れています。Admin API Key を発行し直して、表示された値をそのままコピーしてください
- **「通常の API キー（sk-ant-api…）は使用できません」と表示されて接続できない** — Settings → API keys で発行した通常のキーを貼り付けています。手順 1 のとおり **Settings → Admin keys** で Admin API Key を発行して、その値を貼り付けてください
- **スキャンが認証エラー（401）で失敗する** — Admin API Key が無効化・削除されているか、Admin API を利用できない環境のキーです。Claude Console で Admin API Key の状態を確認し、必要なら発行し直して認証情報を上書きしてください
- **ワークスペース名が付かない** — ワークスペース一覧の取得に失敗した回は、キーの取り込みだけを行い名前の付与を見送ります（スキャン履歴に警告が残ります）。次回のスキャンで補完されます
