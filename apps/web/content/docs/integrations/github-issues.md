---
title: GitHub Issues インテグレーションのセットアップ
description: Task の要対応から GitHub の Issue を作るための、GitHub App の作成と接続の手順
order: 2
---

# GitHub Issues インテグレーションのセットアップ

GitHub Issues を接続すると、**Task** 画面の要対応から GitHub の Issue を作り、状態を同期できます。スキャンは行いません。

## 接続の前に

- Issue を作れるのは、**非公開（private）のリポジトリだけ**です。公開（public）と internal のリポジトリは接続できません
- Issue には Credential の名前や設置場所が書かれます。**リポジトリを読める人は、その内容も読めます**。閲覧者を絞ったリポジトリを使ってください
- スキャン用の GitHub App は使えません。Issue の読み書きだけができる App を別に用意します
- 接続できるのは 1 組織に 1 つです

## 1. GitHub App を作成する

1. リポジトリを持つ Organization の設定画面から **Settings → Developer settings → GitHub Apps → New GitHub App** を開きます
2. **GitHub App name** に任意の名前を入力します（例: `seiton-issues-myorg`）。Issue の作成者として表示されます
3. **Homepage URL** に任意の URL を入力します
4. **Webhook** セクションの **Active** のチェックを外します
5. **Repository permissions** で、次の権限だけを付与します

   | 権限 | アクセス | 用途 |
   | --- | --- | --- |
   | Issues | Read and write | Issue の作成・状態の取得・コメント・クローズ |
   | Metadata | Read-only | リポジトリが非公開かの確認（自動で付与されます） |

6. **Where can this GitHub App be installed?** は **Only on this account** のままにします
7. **Create GitHub App** をクリックします

> 上の表にない権限が付いている App では接続できません。

## 2. 接続に使う値を用意する

1. App の設定画面（**General**）に表示される **App ID**（数字）を控えます。**Client ID** は使えません
2. **Private keys** セクションで **Generate a private key** をクリックし、`.pem` ファイルをダウンロードします
3. **Install App** タブから Organization に **Install** します。**Only select repositories** を選び、Issue を作るリポジトリだけを指定してください
4. インストール後に表示されるページの URL（`https://github.com/organizations/<組織名>/settings/installations/<数値>`）の末尾の数値が **Installation ID** です

## 3. seiton に接続する

1. seiton の **Integrations** 画面の **Issue 連携** タブを開き、「利用可能なインテグレーション」の GitHub Issues で **接続する** をクリックします
2. **リポジトリ** に、Issue を作るリポジトリを `組織名/リポジトリ名` の形で入力します
3. **App ID**、**Private Key**（`.pem` ファイルの内容全文）、**Installation ID** を入力します
4. **接続する** をクリックします

接続するときに、App の権限とリポジトリが非公開であることを確認します。条件に合わなければ理由が表示され、接続されません。

> 預けた Private Key は seiton 自身のインベントリにも自動登録され、他の Credential と同じように棚卸し対象として管理されます。

## Issue を作成する

1. **Task** 画面を開き、対象の行の **Issue を作成** をクリックします
2. 作成されると、行に Issue の番号が表示されます。クリックすると GitHub で開きます

- Issue は Credential / Location ごとに 1 件です。同じ Credential に複数の要対応があれば、1 件の Issue にまとめて書かれ、どの行にも同じ番号が表示されます
- **Note未紐付け** からは作成できません
- Issue に書かれるのは、名前（Location は識別子）、サービスと種別、対応が必要な理由、期限、seiton へのリンクです。Credential の値や末尾の文字、メモは書かれません
- Issue の内容は作成した時点のものです。後から期限などが変わっても更新されません

## Issue との同期

seiton は GitHub に定期的に問い合わせ、数分以内に状態を反映します。

| できごと | seiton の動作 |
| --- | --- |
| 要対応が解消した | Issue を閉じ、解消を確認したことをコメントします。Issue がすでに閉じられていれば、何もしません |
| Issue が閉じられたが、要対応は残っている | 要対応は **Task** 画面に残り、まだ解消を確認できていないことを表示します。Issue は開き直しません |
| Issue の担当者が変わった | **Task** 画面の行に担当者を表示します。複数いるときは最初の 1 人です |
| Issue が削除された、または読めなくなった | 「Issue を確認できません」と表示します。不要なら紐付けを解除してください |
| 対象の記録が seiton から削除された | 同期を終えることを Issue にコメントします。Issue は開いたまま残ります |

- **Issue を閉じても、要対応は解消しません。** 解消したかどうかは、発行元の状態や seiton の記録から判定します。発行元で鍵を失効させた場合などは、次のスキャンの後に解消します
- Issue のタイトル・本文・コメントは同期しません
- Issue の削除や移管は、反映まで最大 1 日ほどかかります
- 漏洩したキーを **対応不要にする** でタスクから外しても、キーは使えるままなので Issue は閉じません。不要なら GitHub で閉じてください
- リポジトリがアーカイブされていると、解消しても Issue は閉じません
- 解消して同期を終えた後に、同じ対象がまた要対応になったときは、新しい Issue を作成できます
- リポジトリが非公開（private）でなくなった場合、コメントは書きません

## 紐付けを解除する

行の Issue の番号の隣にある解除のアイコンをクリックし、**解除する** をクリックします。GitHub の Issue は閉じずに残ります。解除した後は、同じ対象から新しい Issue を作成できます。

## リポジトリを変更する

1. **Integrations** 画面の **Issue 連携** タブで GitHub Issues の行をクリックします
2. **接続設定** の **リポジトリ** で **変更する** をクリックします
3. 新しいリポジトリを入力し、**保存する** をクリックします

先に、GitHub App を新しいリポジトリにもインストールしてください。作成済みの Issue は、元のリポジトリに残ります。

## トラブルシューティング

- **「Issue を同期できていません」と表示される** — **Integrations** 画面の **Issue 連携** タブから GitHub Issues を開くと、同期に失敗した理由が表示されます。GitHub App の停止・取り外しや Private Key の削除をしていないか確認してください。原因を取り除くと、次の同期で表示が消えます
- **「リポジトリ … が見つかりません」と表示される** — リポジトリ名と、GitHub App をそのリポジトリにインストールしたかを確認してください
- **「非公開（private）ではないため、Issue を作れません」と表示される** — 接続した後に公開された場合も、この表示になります。非公開に戻すか、別のリポジトリに変更してください
- **「不要な権限…が付いています」と表示される** — スキャン用の App を使っていないか確認してください。App の権限を減らした場合は、Organization 側で反映されているかも確認してください
- **「Issue が作られたか分かりません」と表示される** — もう一度 **Issue を作成** をクリックしてください。GitHub に Issue ができていれば、それを紐付けます。「確認しています」と表示されたら、10 分ほどおいてからやり直してください
