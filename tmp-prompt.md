GitHub integrationの仕様を変更したいです。

以下の状態に変更してください。

- GitHubのインテグレーション方法は環境変数で指定することができる
  - 指定できる方法はprivate keyを直接環境変数に設定する方法か、Google Cloud KMSに格納されたprivate keyを利用する方法の2つ
  - 後者の実装は後で追加する想定で大丈夫です
- GitHubのインテグレーションが済んでいるかどうかはDBの値で判断するのではなく、環境変数の値から判断する
  - Webのインテグレーション画面で連携有無を表示する際もこれで判断する
  - 連携に利用しているApp、Organizationの情報は[GET /app](https://docs.github.com/ja/rest/apps/apps?apiVersion=2022-11-28#get-the-authenticated-app)APIを叩いて取得し、表示してください
