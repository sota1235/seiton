# 開発者向けドキュメント

このディレクトリには開発者向けのスペック・設計資料を置く。利用者向けのセットアップ手順・機能ガイドは `apps/web/content/docs/` に置き、web アプリの `/docs` で配信する（方針は [spec-user-docs.md](spec-user-docs.md) を参照）。ここにユーザー向けコンテンツは置かないこと。

新しいドキュメントを追加したら、この一覧にも行を追加する。

## 設計上の決定（ADR）

「なぜこうなっているのか」は [adr/](adr/README.md) に、決定ごとに 1 ファイルで記録する。以下の仕様書には、今の仕様を書く。

## 全体

| ファイル | 内容 |
|---|---|
| [SPEC.md](SPEC.md) | プロダクト概要・データモデル・主要機能 |
| [TECH_SPEC.md](TECH_SPEC.md) | 技術スタック・アーキテクチャ・リポジトリ構成 |
| [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) | フェーズ別実装計画・進捗管理（「現在地・引き継ぎメモ」をフェーズ完了時に更新する） |
| [competitive-landscape.md](competitive-landscape.md) | 競合・類似プロダクト調査 |

## コンポーネント別仕様

| ファイル | 内容 |
|---|---|
| [spec-database.md](spec-database.md) | DB スキーマ詳細（全テーブル定義・インデックス）。ER 図は [erd.svg](erd.svg)（`pnpm db:erd` で再生成） |
| [spec-web.md](spec-web.md) | Web アプリ仕様（画面・API） |
| [spec-slack-app.md](spec-slack-app.md) | Slack App 仕様（イベント・インタラクション） |
| [spec-jobs.md](spec-jobs.md) | Cloud Run Jobs 仕様 |
| [spec-scan-async-execution.md](spec-scan-async-execution.md) | スキャン非同期実行・定期実行アーキテクチャ（PostgreSQL キュー採用の経緯） |
| [spec-scan-logs.md](spec-scan-logs.md) | スキャン実行ログの閲覧機能（scan_logs / scan_log_entries・履歴 UI） |

## 機能仕様

| ファイル | 内容 |
|---|---|
| [spec-inventory-lifecycle.md](spec-inventory-lifecycle.md) | Credential / Location のライフサイクル・ステータス管理（active/archived の 2 状態 + 発行元ステータス同期・要対応の導出） |
| [spec-cli.md](spec-cli.md) | seiton CLI（ローカル AI エージェント向け。認証・コマンド体系・npm 配布・MCP 連携） |
| [spec-note.md](spec-note.md) | ノート（Note）による Credential / Location の束ね管理 |
| [spec-unified-service.md](spec-unified-service.md) | サービス定義の Credential / Location 統合 |
| [spec-location-service-type.md](spec-location-service-type.md) | Location のサービス / タイプ・Manual インテグレーション廃止 |
| [spec-credential-service-keytype.md](spec-credential-service-keytype.md) | Credential へのサービス + キータイプ設定（Draft） |

## インテグレーション

| ファイル | 内容 |
|---|---|
| [spec-integration-credential-self-management.md](spec-integration-credential-self-management.md) | インテグレーション認証情報のセルフインベントリ（自動管理） |
| [spec-integration-1password.md](spec-integration-1password.md) | 1Password インテグレーション（選択的アイテム同期） |
| [spec-gcp-keyless.md](spec-gcp-keyless.md) | Google Cloud 連携のキーレス化検討（方式比較・推奨案） |

## 開発ガイド

| ファイル | 内容 |
|---|---|
| [../CLAUDE.md](../CLAUDE.md) | 開発規約（テスト方針・DB 処理の指針・ドキュメント更新ルール・push 前チェック） |
| [release-cli.md](release-cli.md) | CLI（`@sota1235/seiton-cli`）の npm への公開手順・社内 registry での配布 |
| [STORYBOOK.md](STORYBOOK.md) | Storybook ガイド（書き方・モック方法） |
| [spec-user-docs.md](spec-user-docs.md) | ユーザー向けドキュメントのホスティング方針・実装ルール |
