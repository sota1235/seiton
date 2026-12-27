---
title: Devin インテグレーションのセットアップ
description: service user の作成から seiton への接続までの手順
order: 5
---

# Devin インテグレーションのセットアップ

seiton は Devin の API キーで接続し、以下をインベントリに取り込みます。取り込める内容は、契約と **スキャン範囲** によって変わります。

| スキャン範囲 | Secrets | Service User API Key | 必要な契約 |
| --- | --- | --- | --- |
| 1 つの組織 | 指定した組織のもの | 取り込めません | なし（Team プランでも使えます） |
| Enterprise 全体 | すべての組織のもの | すべての service user のもの | Devin Enterprise |

- **Secrets** — Devin に預けている認証情報（API キー・Cookie・ワンタイムパスワードなど）
- **Service User API Key** — Devin の API を呼び出すために発行したキー

シークレットやキーの**値そのものは取得されません**。Devin の API は名前や作成日時などの情報だけを返します。シークレットに付けた Note は、認証情報が書かれている可能性があるため取り込みません。

## 1. seiton 用の service user を作成する

seiton 専用の service user を作成してください。ほかの用途と共用すると、スキャン結果から除外されるキーが増えます（後述）。

### 1 つの組織をスキャンする場合

1. Devin で対象の組織を開き、**Settings → Devin API** の **Service users** タブを開きます
2. **Provision service user** をクリックし、名前（例: `seiton-scanner`）を入力します
3. ロールに **Member** を選びます。Secrets の一覧に必要な権限（Manage Secrets）が含まれています
4. **Expiration** を選んで作成します。`cog_` で始まるキーが表示されます。**この値は再表示できません**。この場でコピーしてください
5. **Settings → Devin API** の上部に表示される Organization ID（`org-` で始まる ID）を控えます

### Enterprise 全体をスキャンする場合

1. **Enterprise settings → Membership** の **Roles** タブで、次の権限を持つ Enterprise のロールを作成します

| 権限 | 用途 |
| --- | --- |
| View Organizations | 組織の一覧 |
| Manage Account Resources | 各組織の Secrets の一覧 |
| View Account Membership | service user の一覧 |
| Manage Account Service Users | service user の API キーの一覧 |

2. **Enterprise settings → Devin API** の **Service users** タブで **Provision service user** をクリックし、**Enterprise** を選びます
3. 作成したロールと **Expiration** を選んで作成し、表示されたキーをコピーします

> Devin には、Secrets や API キーを閲覧するだけの権限がありません。上の権限では作成や削除もできるため、預ける前に Devin の管理者と可否を確認してください。seiton は一覧の取得にしか使いません。

> **Expiration の既定は 30 日です。90 日を選ぶと、差し替えの回数を減らせます。** 選べるのは 7 日・30 日・90 日で、アカウントによっては Never（無期限）も選べます。期限を過ぎるとスキャンが失敗するため、その前に新しい service user を作成し、seiton の認証情報を更新してください。

## 2. seiton に接続する

1. seiton の **Integrations** 画面を開き、「利用可能なインテグレーション」の Devin で **接続する** をクリックします
2. **API キー** に、コピーしたキーを貼り付けます
3. **スキャン範囲** を選びます。**1 つの組織** を選んだ場合は、控えた Organization ID を入力します
4. **接続する** をクリックします

> 預けた API キーは暗号化して保管され、値そのものを後から表示することはできません。また seiton 自身のインベントリにも自動登録され、他の NHI と同じように棚卸し対象として管理されます。

## スキャン結果の見え方

- Secrets は **Secret** タイプの Location として登録されます。Devin で削除すると、次回のスキャンでアーカイブされます
- API キーは **Service User API Key** タイプの Credential として登録されます。有効期限と最終使用日も取り込みます
- API キーは**発行元での状態も同期されます**。Devin で失効した、または期限が切れたキーは、次回のスキャンで「失効済み（発行元）」と表示され、要対応の Task に載ります
- 初めて見つけた時点ですでに使えないキーは登録しません。過去に使い終えたキーで Task が埋まるのを防ぐためです
- seiton に預けたキーと同じ service user のキーは登録しません。どれが預けたキーかを Devin の API から判別できないためです。キーを差し替えた後も、以前の service user のキーは登録しません
- スキャン範囲を **Enterprise 全体** から **1 つの組織** に変えると、取り込み済みの API キーは残りますが、状態は同期されなくなります

## 取り込めないもの

- 組織の Secrets 以外に保存されたシークレット。特定のリポジトリ・Devin Bot・セッションだけで使うものや、個人用（**Only me**）のものは対象外です。必要なものは手動で登録してください
- Personal Access Token と、`apk_` で始まる旧形式の API キー
- 専用環境の Devin Enterprise（`devinenterprise.com` のドメインで利用している場合）

## トラブルシューティング

- **「API キーの形式が正しくありません」と表示されて接続できない** — 貼り付けが途中で崩れています。service user を作成し直して、表示された値をそのままコピーしてください
- **「旧形式の API キー（apk_…）は使用できません」と表示されて接続できない** — 手順 1 のとおり service user を作成し、`cog_` で始まるキーを貼り付けてください
- **「同じ名前のカスタムサービスがある」と表示されて接続できない** — 「Devin」という名前のカスタムサービスが手動で作成されています。登録済みの Credential / Location を別のサービスへ移し、**Settings** でカスタムサービスを削除してから、もう一度接続してください
- **スキャンが認証エラー（401）で失敗する** — キーの期限切れか、service user の削除が考えられます。service user を作成し直して、認証情報を更新してください
- **スキャンが権限エラー（403）や 404 で失敗する** — Organization ID と、service user のロールを確認してください。組織の service user で **Enterprise 全体** を選んだ場合も失敗します
- **スキャンは終わるが「一部失敗」になる** — スキャン履歴の警告に、不足している権限が表示されます。取得できなかった組織や service user の既存データは、削除扱いになりません
