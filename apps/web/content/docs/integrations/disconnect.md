---
title: インテグレーション切断時のキー失効手順
description: 切断後に連携先サービス側で行う認証情報の失効手順
order: 4
---

# インテグレーション切断時のキー失効手順

インテグレーションを切断すると、seiton は預かっていた認証情報を破棄します。**ただし、連携先サービス側のキー自体は有効なまま残ります。** 放置すると「どこからも使われていないのに生きている鍵」になり、これはまさに seiton が検出対象とする放置 NHI の状態です。切断したら、このページの手順で連携先側の失効を必ず行ってください。

## GitHub の場合

seiton 用に作成した GitHub App を今後使わないのであれば、App ごと削除するのが最も確実です。

1. **App のアンインストール** — Organization の **Settings → Third-party Access → GitHub Apps** から対象 App の **Configure** を開き、**Uninstall** します
2. **App の削除** — App の管理画面（**Settings → Developer settings → GitHub Apps**）から対象 App の **Advanced → Delete GitHub App** で削除します

App を残して鍵だけ失効したい場合は、App 設定画面の **Private keys** セクションで該当のキーを **Delete** してください。

## Google Cloud の場合

1. Google Cloud コンソールの **IAM と管理 → サービスアカウント** から、seiton 用のサービスアカウントを開きます
2. **キー** タブで、seiton に預けていたキーを **削除** します
3. サービスアカウント自体を今後使わないのであれば、サービスアカウントごと削除します（付与していた IAM ロールも整理されます）

## Cloudflare の場合

1. Cloudflare ダッシュボードで対象アカウントの **Manage Account → Account API Tokens** を開きます
2. seiton に預けていたトークンのメニューから **Delete** で削除します（無効化だけしたい場合は **Disable**）
3. ユーザーに紐付く API トークンを預けていた場合は、**My Profile → API Tokens** から同様に削除します

## 切断時の seiton 側のデータの扱い

切断ダイアログの「スキャンで検出された Location / Credential も削除する」チェックボックスによって挙動が変わります。

**チェックしない場合（既定）**

- 預かっていた認証情報のインベントリ記録（Credential）は通常の Credential として残ります。連携先のキーはまだ失効していないため、棚卸し対象として追跡を続けられます
- seiton への格納を表す Location だけが解消されます

**チェックした場合**

- 上記の Credential を含め、このインテグレーション経由で検出された NHI データがすべて削除されます。**この操作は取り消せません**
- 連携先のキーを確実に失効させた場合のみ選んでください。失効させずに記録だけ消すと、追跡できない鍵が残ります
