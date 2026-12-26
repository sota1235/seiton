# 実装計画

何が終わっていて、次に何をするかを書く。今の仕様は [specs/](specs/)、そう決めた理由は [adr/](adr/README.md) を参照する。

- フェーズごとに、動作を確認できる状態を作る
- 作業を終えたら「現在地・引き継ぎメモ」とフェーズの状態を更新する
- 終わったタスクのチェックリストは残さない。経緯は PR とコミット履歴で追える

## 現在地・引き継ぎメモ

最終更新: 2026-12-26

**直近の完了**

- Phase 14-0 / 14-1: API トークン、ブラウザログイン、CLI の参照・登録・更新コマンド、npm への公開ワークフロー
- インベントリのライフサイクル再編と Anthropic インテグレーション（[spec-inventory-lifecycle.md](specs/spec-inventory-lifecycle.md) Phase A〜D）

**次にやること**

1. CLI の公開（Phase 14-1 の残り）
   - `main` を staging にデプロイし、IAP 越しの `seiton auth login` を確かめる
   - macOS / Windows のキーチェーン保管とブラウザ起動を実機で確かめる
   - npm と GitHub の初回設定をして、最初のバージョンを公開する（[release-cli.md](guides/release-cli.md)）
2. Phase 14-3（MCP サーバー）

## フェーズの状態

| フェーズ | 内容 | 状態 |
| --- | --- | --- |
| 0 | リポジトリ基盤・DB 環境 | 完了 |
| 1 | Web 基盤・認証 | 完了 |
| 2 | インテグレーション管理・GitHub スキャン | 完了 |
| 3 | Inbox・リスク評価 | Inbox は完了（要対応を導出する方式）。リスク評価は未実装 |
| 4 | インベントリ・アイデンティティ詳細 | 完了 |
| 5 | Slack App・JIT Enrichment | 一部。最初の DM を送る導線がない |
| 6 | Slack リスク通知 | 未着手 |
| 7 | Google Cloud / AWS スキャン | 完了 |
| 8 | ポリシー管理画面 | 未着手 |
| 9 | ローテーション監視 | 期限切れの表示は完了。期限前の通知は未着手 |
| 10-A | 手動の staging デプロイ | 完了 |
| 10-B | 本番環境・自動デプロイ | 未着手（スキャンの定期実行とイメージの公開は完了） |
| 11 | ノートによる束ね管理 | 画面と API は完了。Slack 連携は未着手 |
| 12 | Location のサービス / タイプ・Manual インテグレーション廃止 | 完了 |
| 13 | サービス定義の Credential / Location 統合 | 完了 |
| 14 | seiton CLI | 14-1 まで実装済み。npm への公開は未実施 |

Cloudflare・1Password・Anthropic のスキャンは、フェーズを立てずに追加した。

## 残っている作業

### Phase 3・6・8: リスク評価とポリシー

`policies` / `risks` / `inbox_items` テーブルは初期に作ったが、マイグレーション 0005 で削除した。今の Inbox は、要対応タスクをインベントリから導出する（[ADR 008](adr/008-two-state-inventory-lifecycle.md)）。作るときは、保存するものから設計し直す。

- [ ] ポリシーの保存と評価（構想は [spec-jobs.md §3](specs/spec-jobs.md)）
- [ ] ポリシーの管理画面と API（構想は [spec-web.md §2.6・§3.5](specs/spec-web.md)。`/policies` は空のページだけがある）
- [ ] リスク検知時の Slack 通知（構想は [spec-slack-app.md §4](specs/spec-slack-app.md)）

ジョブの起動には Pub/Sub ではなく、スキャンと同じ pg-boss のキューを使う（[ADR 005](adr/005-postgres-scan-queue.md)）。

### Phase 5: Slack App

- [ ] 情報の入力を依頼する最初の DM を送る導線。DM の本文、入力モーダル、担当者の変更は実装済みだが、送信元になる画面や処理が今のコードにない

### Phase 9: ローテーション監視

- [ ] 期限が近い Credential の表示・通知（今は期限を過ぎたものだけを Inbox に出す）

### Phase 10-B: 本番環境・自動デプロイ

- [ ] 本番環境の Terraform（`sota1235_terraform`）、シークレットの投入、OAuth クライアントの発行
- [ ] `main` への push・タグ push での自動デプロイ
- [ ] slack-app → web の認証を、共有シークレットから Google-signed ID Token に変える

### Phase 11: ノートの Slack 連携

- [ ] Slack 通知の宛先に、ノートの管理者・管理チームを含める（Phase 6 が前提）
- [ ] Slack の入力モーダルでノートを選べるようにする

### Phase 14: seiton CLI

詳細は [spec-cli.md](specs/spec-cli.md)。

- 14-1（残り）
  - [ ] npm と GitHub の初回設定、最初のバージョンの公開
  - [ ] 実際の IAP 環境と、macOS / Windows のキーチェーン・ブラウザ起動での動作確認
- 14-2: ブラウザログインは 14-1 に統合した（以降の番号は変えない）
- 14-3: MCP サーバー
  - [ ] `seiton mcp`（stdio）。ツールは CLI / `schema` と同じ `CommandDefinition` から作り、`read` スコープでは書き込みツールを登録しない
  - [ ] ユーザードキュメント `content/docs/cli/agents.md`
- 14-4: 運用機能
  - [ ] トークンのセルフインベントリ（`seiton` プリセットに keyType `Personal Access Token`、managed Credential、日次アーカイブ）
  - [ ] `credential list` の `identifierHint` フィルタ、レート制限

### その他

- [ ] Google Cloud キーレス連携のセルフインベントリ対応と移行導線（[spec-gcp-keyless.md](specs/spec-gcp-keyless.md) K3 以降）
- [ ] Anthropic の Usage API による最終使用日時（[spec-inventory-lifecycle.md](specs/spec-inventory-lifecycle.md) Phase D-2）
- [ ] Credential 側のスキャナ解決を、名前ではなく key で行う（[spec-location-service-type.md §11](specs/spec-location-service-type.md)）

スキャナの改善や不具合は [GitHub の issue](https://github.com/sota1235/seiton/issues) で管理する。

## 既知の注意点

- `apps/web` の tsconfig は `exactOptionalPropertyTypes: false`（NextAuth v5 との互換のため）
- 各 Dockerfile は、リポジトリのルートをビルドコンテキストにする
- `apps/slack-app` は `@seiton/db` に依存しない。データの操作は web の Internal API を通す
- Internal API の認証は、どの環境でも共有シークレット（`INTERNAL_API_SECRET`）を使っている
- 新しいリソースやアクションの権限は `packages/shared/src/authorization.ts` に足す
- ユーザーのロールは Auth.js のセッション（`session.user.role`）に入る。型は `next-auth.d.ts` で拡張している
- Terraform（`sota1235_terraform`）
  - `google_sql_database_instance` で `db-f1-micro` などの shared-core を使うときは、`settings.edition = "ENTERPRISE"` を明示する（既定の `ENTERPRISE_PLUS` は非対応）
  - `google_cloud_run_v2_service` / `google_cloud_run_v2_job` の `deletion_protection` は既定で `true`。tainted からの置き換えでは先に `false` への更新が要るため、`terraform untaint` してから変更を適用する
  - `google_sql_user`（PostgreSQL）はパスワードが必須。`random_password` で生成し、tfstate に平文が残ることは許容する
