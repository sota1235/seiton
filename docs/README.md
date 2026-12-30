# 開発者向けドキュメント

このディレクトリには開発者向けのスペック・設計資料を置く。利用者向けのセットアップ手順・機能ガイドは `apps/web/content/docs/` に置き、web アプリの `/docs` で配信する（方針は [spec-user-docs.md](specs/spec-user-docs.md) を参照）。ここにユーザー向けコンテンツは置かないこと。

| 置き場所 | 書くもの |
|---|---|
| `docs/` 直下 | プロダクトと技術の全体像、実装計画 |
| [`docs/specs/`](#仕様書) | 今の仕様。未実装の構想は、その旨を見出しか冒頭に書く |
| [`docs/adr/`](adr/README.md) | そう決めた理由と、採用しなかった案 |
| [`docs/guides/`](#開発ガイド) | 作業の手順 |

ドキュメントを追加・移動したら、この一覧も更新する。仕様書の節番号はコードのコメントから参照されているため、変えないこと。

適用済みのマイグレーション（`packages/db/drizzle/`）のコメントには、仕様書を `docs/` 直下に置いていた頃のパスが残っている。同じ名前のファイルが `docs/specs/` にある。

## 全体

| ファイル | 内容 |
|---|---|
| [SPEC.md](SPEC.md) | プロダクト概要・データモデル・主要機能 |
| [TECH_SPEC.md](TECH_SPEC.md) | 技術スタック・アーキテクチャ・リポジトリ構成 |
| [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) | 現在地・残っている作業・既知の注意点（「現在地・引き継ぎメモ」をフェーズ完了時に更新する） |
| [erd.svg](erd.svg) | ER 図（`pnpm db:erd` で再生成） |
| [competitive-landscape.md](competitive-landscape.md) | 競合・類似プロダクト調査 |

## 仕様書

### コンポーネント別

| ファイル | 内容 |
|---|---|
| [spec-database.md](specs/spec-database.md) | DB スキーマ詳細（全テーブル定義・インデックス）。ER 図は [erd.svg](erd.svg)（`pnpm db:erd` で再生成） |
| [spec-web.md](specs/spec-web.md) | Web アプリ仕様（画面・API） |
| [spec-slack-app.md](specs/spec-slack-app.md) | Slack App 仕様（イベント・インタラクション） |
| [spec-jobs.md](specs/spec-jobs.md) | scanner・migration の仕様（取得する項目・エラー処理） |
| [spec-scan-async-execution.md](specs/spec-scan-async-execution.md) | スキャン非同期実行・定期実行アーキテクチャ |
| [spec-scan-logs.md](specs/spec-scan-logs.md) | スキャン実行ログの閲覧機能（scan_logs / scan_log_entries・履歴 UI） |

### 機能

| ファイル | 内容 |
|---|---|
| [spec-inventory-lifecycle.md](specs/spec-inventory-lifecycle.md) | Credential / Location のライフサイクル・ステータス管理（active/archived の 2 状態 + 発行元ステータス同期・要対応の導出） |
| [spec-cli.md](specs/spec-cli.md) | seiton CLI（ローカル AI エージェント向け。認証・コマンド体系・npm 配布・MCP 連携） |
| [spec-note.md](specs/spec-note.md) | ノート（Note）による Credential / Location の束ね管理 |
| [spec-issue-tracker.md](specs/spec-issue-tracker.md) | 要対応タスクからの Issue の作成と双方向同期（GitHub Issues。Jira は未実装） |
| [spec-leak-matching.md](specs/spec-leak-matching.md) | gitleaks や TruffleHog で見つかった漏洩キーと台帳の突合（AWS / Google Cloud から） |
| [spec-demo.md](specs/spec-demo.md) | 公開デモ（ログインなし・読み取り専用のデモモードと、デモデータ） |
| [spec-user-docs.md](specs/spec-user-docs.md) | ユーザー向けドキュメントのホスティング方針・実装ルール |
| [spec-unified-service.md](specs/spec-unified-service.md) | サービス定義の Credential / Location 統合 |
| [spec-location-service-type.md](specs/spec-location-service-type.md) | Location のサービス / タイプ・Manual インテグレーション廃止 |
| [spec-credential-service-keytype.md](specs/spec-credential-service-keytype.md) | Credential へのサービス + キータイプ設定（当初の設計。今の仕様は spec-unified-service.md） |
| [spec-extension-sync.md](specs/spec-extension-sync.md) | Chrome 拡張による SaaS credential 半自動同期（Notion 等、API スキャン不可の SaaS 向け） |

### インテグレーション

| ファイル | 内容 |
|---|---|
| [spec-integration-credential-self-management.md](specs/spec-integration-credential-self-management.md) | インテグレーション認証情報のセルフインベントリ（自動管理） |
| [spec-integration-1password.md](specs/spec-integration-1password.md) | 1Password インテグレーション（選択的アイテム同期） |
| [spec-gcp-keyless.md](specs/spec-gcp-keyless.md) | Google Cloud のキーレス連携（テナントごとのサービスアカウント） |
| [spec-anthropic-keyless.md](specs/spec-anthropic-keyless.md) | Anthropic のキーレス連携（Workload Identity Federation。実装済み・既定では無効） |

## 開発ガイド

| ファイル | 内容 |
|---|---|
| [../CLAUDE.md](../CLAUDE.md) | 開発規約（テスト方針・DB 処理の指針・ドキュメント更新ルール・push 前チェック） |
| [aws-external-id-audit.md](guides/aws-external-id-audit.md) | ExternalId の条件を確かめないまま取り込んだ AWS のデータを、運用者が調べて片付ける手順 |
| [demo.md](guides/demo.md) | 公開デモの動かし方・更新のしかた・デモデータの直し方 |
| [design-system.md](guides/design-system.md) | web アプリの部品・色・画面のルール |
| [formal-verification.md](guides/formal-verification.md) | Lean による判定の証明と、本物の実装との突き合わせ |
| [release-cli.md](guides/release-cli.md) | CLI（`@sota1235/seiton-cli`）の npm への公開手順・社内 registry での配布 |
| [self-hosting/](guides/self-hosting/README.md) | seiton を自分のクラウドにデプロイする手順。共通の説明と、クラウドごとの手順（今は [Google Cloud](guides/self-hosting/google-cloud.md) だけ） |
| [storybook.md](guides/storybook.md) | Storybook ガイド（書き方・モック方法） |
| [testing.md](guides/testing.md) | どの層で何を確かめるか・組織の分離とスキャナの確認・意味のないテストを書かないための決まり |
