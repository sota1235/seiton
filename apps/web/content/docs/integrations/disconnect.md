---
title: インテグレーション切断時のキー失効手順
description: 切断後に連携先サービス側で行う認証情報の失効手順
order: 3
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

## 切断時の seiton 側のデータの扱い

- 預かっていた認証情報のインベントリ記録（Credential）は残ります。seiton への格納を表す Location だけが解消されます
- 切断ダイアログで「スキャンで検出された Location / Credential も削除する」にチェックを入れた場合は、このインテグレーション経由で検出された NHI データもすべて削除されます。**この操作は取り消せません**
