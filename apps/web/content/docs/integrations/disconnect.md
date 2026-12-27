---
title: インテグレーション切断時のキー失効手順
description: 切断後に連携先サービス側で行う認証情報の失効手順
order: 6
---

# インテグレーション切断時のキー失効手順

インテグレーションを切断すると、seiton は預かっていた認証情報を破棄します。**ただし、連携先サービス側のキー自体は有効なまま残ります。** 放置すると「どこからも使われていないのに生きている鍵」になり、これはまさに seiton が検出対象とする放置 NHI の状態です。切断したら、このページの手順で連携先側の失効を必ず行ってください。

## 切断の操作

1. **Integrations** 画面で、切断するインテグレーションの行をクリックして詳細ページを開きます
2. 概要タブの末尾にある **切断** セクションで **切断する** をクリックします
3. 切断ダイアログで検出データの扱い（下記）を選び、**切断する** をクリックします

> スキャンの実行中は切断できません。スキャンの完了を待ってからやり直してください（進行中のスキャンは詳細ページの **スキャン履歴** タブで確認できます）。

## 切断時のデータの残り方

切断ダイアログの選択によって、スキャンで検出したデータの扱いが変わります。

- **そのまま切断（デフォルト）** — スキャンで検出した Location / Credential は削除されず残ります。接続の記録も残るため、あとからスキャン履歴を確認できます。残ったデータは Task に「切断済み連携由来」として表示され、再接続するか、不要であればアーカイブするかをあとから判断できます
- **「スキャンで検出された Location / Credential も削除する」にチェック** — このインテグレーション経由で検出されたデータを接続の記録ごと完全に削除します。サービスの解約や接続の作り直しのときに使ってください。**この操作は取り消せません**

> AWS と、キーレスで接続した Google Cloud は例外です。これらの接続では seiton にキーを預けないため、失効すべき鍵がありません（後述の各節を参照）。

## GitHub の場合

seiton 用に作成した GitHub App を今後使わないのであれば、App ごと削除するのが最も確実です。

1. **App のアンインストール** — Organization の **Settings → Third-party Access → GitHub Apps** から対象 App の **Configure** を開き、**Uninstall** します
2. **App の削除** — App の管理画面（**Settings → Developer settings → GitHub Apps**）から対象 App の **Advanced → Delete GitHub App** で削除します

App を残して鍵だけ失効したい場合は、App 設定画面の **Private keys** セクションで該当のキーを **Delete** してください。

## Google Cloud の場合

接続時に選んだ認証方式によって手順が異なります。どちらの方式で接続したかは、Integrations 画面で行をクリックして開く詳細ページの **接続設定** にある **認証方式**（**キーレス** または **サービスアカウントキー**）で確認できます。認証方式が表示されない古い接続では、**Service Account** 欄が `tenant-` で始まるメールアドレスならキーレス方式です。

### キーレスで接続していた場合

seiton にキーを預けていないため、失効すべき鍵はありません。組織の Google Cloud 接続がすべてなくなった時点で、seiton 側のサービスアカウントは自動的に**無効化**され、アクセスは止まります。

同じサービスアカウントは再接続時にそのまま使われるため、**再び接続する予定があるなら付与した IAM ロールは残しておけます**。完全にアクセスを断ちたい場合は、以下を行ってください。

1. ロールを付与したプロジェクト（組織スキャンの場合は組織）の **IAM** を開きます
2. seiton のサービスアカウント（`tenant-` で始まるメールアドレス）に付与したロールをすべて削除します

### サービスアカウントキーで接続していた場合

1. Google Cloud コンソールの **IAM と管理 → サービスアカウント** から、seiton 用のサービスアカウントを開きます
2. **キー** タブで、seiton に預けていたキーを **削除** します
3. サービスアカウント自体を今後使わないのであれば、サービスアカウントごと削除します（付与していた IAM ロールも整理されます）

## AWS の場合

AWS の接続では seiton にアクセスキーを預けていないため、失効すべき鍵はありません。代わりに、seiton に引き受けさせていた IAM ロールを使えなくします。

1. IAM コンソールの **ロール** から、seiton 用に作成したロール（例: `seiton-scanner`）を開きます
2. このロールを今後使わないのであれば、**ロールごと削除** します
3. ロールを残す場合は、**信頼関係** タブから seiton の実行環境のプリンシパルを削除し、引き受けられない状態にします

## Cloudflare の場合

1. Cloudflare ダッシュボードで対象アカウントの **Manage Account → Account API Tokens** を開きます
2. seiton に預けていたトークンのメニューから **Delete** で削除します（無効化だけしたい場合は **Disable**）
3. ユーザーに紐付く API トークンを預けていた場合は、**My Profile → API Tokens** から同様に削除します

## Claude の場合

1. [Claude Console](https://console.anthropic.com/) の **Settings → Admin keys** を開きます
2. seiton に預けていた Admin API Key を **Delete** で削除します（無効化だけしたい場合は **Disable**）

## OpenAI の場合

1. [OpenAI Platform](https://platform.openai.com/settings/organization/admin-keys) の **Settings → Organization → Admin keys** を開きます
2. seiton に預けていた Admin API Key を失効（Revoke）させます

## Devin の場合

1. Devin で、service user を作成した画面（組織の **Settings → Devin API**、または **Enterprise settings → Devin API**）の **Service users** タブを開きます
2. seiton 用に作成した service user の行で **Delete service user** を選びます。キーはすぐに使えなくなります

## 1Password の場合

1. [1Password.com](https://1password.com/) の **Developer → Infrastructure Secrets Management** を開きます
2. seiton 用に作成した Service Account を選び、削除（Revoke）します

> 1Password の切断では、同期候補・承認状態の一覧（同期対象の管理画面に表示されていたもの）も削除されます。スキャンで検出された Location の扱いは、下記のチェックボックスの挙動に従います。

## 切断時の seiton 側のデータの扱い

切断ダイアログの「スキャンで検出された Location / Credential も削除する」チェックボックスによって挙動が変わります。

**チェックしない場合（既定）**

- 預かっていた認証情報のインベントリ記録（Credential）は通常の Credential として残ります。連携先のキーはまだ失効していないため、棚卸し対象として追跡を続けられます
- seiton への格納を表す Location だけが解消されます

**チェックした場合**

- 上記の Credential を含め、このインテグレーション経由で検出された NHI データがすべて削除されます。**この操作は取り消せません**
- 削除されるのは**スキャンが検出した Credential のみ**です。手動で登録した Credential は、このインテグレーションの Location にリンクされていても削除されません
- 連携先のキーを確実に失効させた場合のみ選んでください。失効させずに記録だけ消すと、追跡できない鍵が残ります

> AWS は seiton にキーを預けないため、「預かっていた認証情報の Credential」自体が存在しません。チェックの有無で変わるのは、スキャンで検出された Location（Secrets Manager のシークレット）と Credential（IAM アクセスキー）を削除するかどうかだけです。
