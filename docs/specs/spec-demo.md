# 公開デモ

アカウントなしで seiton の画面を見られるデモ。変更はできない。そう決めた理由は [ADR 027](../adr/027-public-demo.md)、動かし方と更新のしかたは [demo.md](../guides/demo.md) を参照。

## 1. 構成

1 つのコンテナ（`demo/Dockerfile`）に、web と PostgreSQL 16 が入る。web と migration は、同じコミットから公開したイメージをそのまま使う。

| 時点 | 処理 |
|---|---|
| ビルド（`demo/prepare.sh`） | DB の作成、マイグレーション、プリセットのシード、読み取り専用ユーザー `demo_reader` の作成 |
| 起動（`demo/start.sh`） | ビルド時の DB の複製 → PostgreSQL の起動 → デモデータの作成 → `demo_reader` で web を起動 |

scanner と slack-app は動かさない。

## 2. デモモード

`DEMO_MODE=true` のとき、web は次のように動く（`apps/web/src/lib/demo-mode.ts`）。

- `auth()` は、誰が開いてもデモユーザーのセッションを返す。スキャン履歴など admin だけの画面も見せるため、ロールは admin
- `/login` は `/inbox` に移し、`/api/auth/*` は 404 にする
- 画面の上に、デモであることと、実際の認証情報を入力しないことを表示する。サインアウトは出さない

起動時に次を確かめ、当てはまらなければ終了する（`apps/web/src/lib/demo-startup.ts`）。

- DB にある組織が、デモの組織（`demo-org`）だけ
- 外部サービスの鍵や Internal API のシークレットなど、デモに不要な設定がない

## 3. 変更の拒否

1. `proxy.ts` が GET・HEAD 以外を 403（`code: DEMO_READ_ONLY`）で拒否する。本文は読まない
2. GET でも、GitHub のチームの取得と Internal API は同じように拒否する
3. DB には、SELECT だけを許可し、既定で読み取り専用のユーザーで接続する。管理者はコンテナ内のソケットからしか接続できない

変更する操作のボタンは残す。画面は、API が返した `error` の文言をそのまま表示する。新しい操作を足すときも、`apiErrorMessage` か `mutateOrAlert` で理由を表示すること。

## 4. デモデータ

架空の EC サイト運営会社「サンプルストア」の台帳（`packages/db/src/seeds/demo/data.ts`）。

- 日付は「何日前か」で書き、起動した時点から計算する
- Task のすべての種別が 1 件以上出る
- 実在の組織やアカウントを指しうる URL は入れない。このため、リンク先が必要になる GitHub Issues の連携は含めず、漏洩箇所のリポジトリのホストは `git.example.com` にしている
- 組織が 1 つでもある DB には作らない（`seedDemo` が失敗する）
- 接続の認証情報は、画面に「設定済み」と出すためだけの中身のない値。暗号化の鍵は保存しない

## 5. テスト

`apps/web/e2e-demo/`。設定は `playwright.demo.config.ts`。ログインとサーバーの環境変数が違うため、通常の E2E とは分ける。CI では `E2E Test` ジョブで続けて実行する。
