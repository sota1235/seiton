# 実装計画

何が終わっていて、次に何をするかを書く。今の仕様は [specs/](specs/)、そう決めた理由は [adr/](adr/README.md) を参照する。

- フェーズごとに、動作を確認できる状態を作る
- 作業を終えたら「現在地・引き継ぎメモ」とフェーズの状態を更新する
- 終わったタスクのチェックリストは残さない。経緯は PR とコミット履歴で追える

## 現在地・引き継ぎメモ

最終更新: 2027-01-01

**直近の完了**

- 検出した Location に読みやすい名前を自動で付ける（[ADR 044](adr/044-generated-location-names.md)）。1Password のアイテムへのリンクを、アカウント URL が未設定でも作る。実際の 1Password では未確認
- Chrome 拡張の、対象のページでのアイコンの切り替えと同期の案内（[ADR 043](adr/043-opt-in-sync-prompt.md)）。実際の Notion では未確認
- Notion のコネクトの詳細ページをスキャンし、設定ページのリンクを詳細ページにする（[仕様 §5.3](specs/spec-extension-sync.md)）。実際の Notion では未確認
- Chrome 拡張を web の画面から配り、古い拡張に更新を案内する（[ADR 042](adr/042-extension-zip-from-web.md)）。Docker イメージに同梱した状態は未確認
- 作成する Issue のラベルを、オーナーチームごとにそのチームのメンバーが決める設定（[ADR 041](adr/041-issue-rules-per-owner-team.md)）
- 漏洩したキーと台帳の突合（[spec-leak-matching.md](specs/spec-leak-matching.md)）。gitleaks と TruffleHog の結果の取り込み、CI 用のスコープ `leak_import`、Slack 通知。実際のキーと Slack では未確認
- CLI 0.3.0 の npm への公開（2026-12-30）。リリース PR の作成と、マージ後の仮置きは自動で進む（[ADR 039](adr/039-release-tags-per-product.md)）
- API トークンごとのレート制限と、CLI・MCP の自動の待機（[ADR 038](adr/038-api-token-rate-limit.md)）
- 期限が近い・過ぎた Credential を、その管理者に Slack の DM で送る（[ADR 037](adr/037-deadline-dm-to-admins.md)）。既定では送らない
- 未紐付けの Location の情報の入力を、Slack の DM で依頼する（[ADR 036](adr/036-input-requests-by-dm.md)）。1 人が送れるのは 1 時間に 30 件まで。実際の Slack では未確認
- Slack で操作した人を、メールアドレスで seiton のメンバーに対応付ける（[ADR 035](adr/035-resolve-slack-users-by-email.md)）。担当者への DM の土台
- キーの入れ替え。古いキーの設置先・管理者などを新しいキーに引き継ぐ（[ADR 034](adr/034-credential-replacement.md)）。検出した新しいキー側からの提案と、CLI からの操作は未実装（#306）
- 接続先のラベルから Location のオーナーチームと管理者を設定する機能（[ADR 031](adr/031-owners-from-labels.md)）。実際の Google Cloud・AWS・1Password での動作確認は未実施
- 公開デモ（[spec-demo.md](specs/spec-demo.md)）。Cloud Run で公開済み。更新は `seiton-deployer` の `Deploy Demo` で行う
- Phase 15 の手順 2・3: GitHub Issues への接続、Task 画面からの Issue の作成、双方向の同期
- Phase 14-3: MCP サーバー（`seiton mcp`）
- Phase 14-0 / 14-1: API トークン、ブラウザログイン、CLI の参照・登録・更新コマンド、npm への公開ワークフロー
- インベントリのライフサイクル再編と Anthropic インテグレーション（[spec-inventory-lifecycle.md](specs/spec-inventory-lifecycle.md) Phase A〜D）
- OpenAI インテグレーション（[spec-jobs.md](specs/spec-jobs.md) §2.3）。実際の OpenAI の組織での動作確認は未実施

**次にやること**

1. CLI の実環境での動作確認（Phase 14 の残り）
   - IAP 越しの `seiton auth login` を staging で確かめる
   - macOS / Windows のキーチェーン保管とブラウザ起動を実機で確かめる
   - 実際の MCP クライアント（Claude Code など）から `seiton mcp` を使う
2. Phase 15（外部の Issue との連携）
   - 実際の GitHub App と非公開リポジトリで、接続・作成・照合・同期を確かめる。照合は、作成した Issue に `performed_via_github_app` が入ることが前提。リポジトリにないラベルを指定したときに GitHub が自動で作るかも、公式の仕様に書かれていないため確かめる。自動テストは GitHub の応答を置き換えている
3. Phase 16（漏洩したキーの突合）
   - staging にデプロイし、実際の AWS / Google Cloud のキーで、gitleaks と TruffleHog の結果を突合できるか確かめる
   - 実際の Slack で、漏洩の通知を確かめる
   - 利用者向けドキュメントの GitHub Actions の設定例を動かす

## フェーズの状態

| フェーズ | 内容 | 状態 |
| --- | --- | --- |
| 0 | リポジトリ基盤・DB 環境 | 完了 |
| 1 | Web 基盤・認証 | 完了 |
| 2 | インテグレーション管理・GitHub スキャン | 完了 |
| 3 | Inbox・リスク評価 | Inbox は完了。リスク評価は廃止（[ADR 014](adr/014-retire-risk-engine.md)） |
| 4 | インベントリ・アイデンティティ詳細 | 完了 |
| 5 | Slack App・JIT Enrichment | 一部。最初の DM を送る導線がない |
| 6 | Slack リスク通知 | 廃止（同上） |
| 7 | Google Cloud / AWS スキャン | 完了 |
| 8 | ポリシー管理画面 | 廃止（同上） |
| 9 | ローテーション監視 | 画面の表示と Slack 通知は完了。担当者への DM は未着手 |
| 10-A | 手動の staging デプロイ | 完了 |
| 10-B | 本番環境・自動デプロイ | 未着手（スキャンの定期実行とイメージの公開は完了） |
| 11 | ノートによる束ね管理 | 画面と API は完了。Slack 連携は未着手 |
| 12 | Location のサービス / タイプ・Manual インテグレーション廃止 | 完了 |
| 13 | サービス定義の Credential / Location 統合 | 完了 |
| 14 | seiton CLI | 14-1 と 14-3（MCP サーバー）まで実装済み。npm に 0.3.0 を公開済み |
| 15 | 外部の Issue との連携 | GitHub Issues との接続・作成・同期まで実装済み。Jira は未着手（[spec-issue-tracker.md](specs/spec-issue-tracker.md)） |
| 16 | 漏洩したキーと台帳の突合 | 無効化されたキーの状態の保存、gitleaks と TruffleHog の結果の取り込み（CLI・API）、画面と「対応不要にする」、CI 用のスコープ `leak_import`、Slack 通知（[ADR 040](adr/040-leak-notification-on-drain.md)）まで完了（[spec-leak-matching.md](specs/spec-leak-matching.md)） |

Cloudflare・1Password・Anthropic・OpenAI・Devin のスキャンは、フェーズを立てずに追加した。

## 残っている作業

### Phase 5: Slack App

- [x] 未紐付けの Location の情報の入力を、Task 画面から Slack の DM で依頼する（[spec-slack-app.md](specs/spec-slack-app.md) §3、[ADR 036](adr/036-input-requests-by-dm.md)）
- [ ] 実際の Slack での動作確認（`users:read`・`users:read.email` の権限が必要）

### Phase 9: ローテーション監視

- [x] 期限が近い Credential と、有効期限が切れた Credential を Inbox に出す
- [x] 期限が近い・過ぎた Credential を、1 日 1 回 Slack に通知する（組織で 1 チャンネル）
- [x] staging の scanner に `SLACK_BOT_TOKEN`・`SEITON_WEB_URL` を渡し、`POST /notify/daily` を叩く Cloud Scheduler を追加する（`sota1235_terraform`）
- [x] チームごとの通知先（[#38](https://github.com/sota1235/seiton/issues/38)）
- [x] 管理者への DM。毎週月曜のまとめと、期限の当日に送る。組織ごとに admin が有効にする（[ADR 037](adr/037-deadline-dm-to-admins.md)）。実際の Slack では未確認

### Phase 10-B: 本番環境・自動デプロイ

- [ ] 本番環境の Terraform（`sota1235_terraform`）、シークレットの投入、OAuth クライアントの発行
- [ ] `main` への push・タグ push での自動デプロイ
- [ ] slack-app → web の認証を、共有シークレットから Google-signed ID Token に変える

### Phase 11: ノートの Slack 連携

- Slack 通知の宛先にノートの管理者・管理チームを含める案は、通知そのものがないため保留
- [ ] Slack の入力モーダルでノートを選べるようにする

### Phase 14: seiton CLI

詳細は [spec-cli.md](specs/spec-cli.md)。

- 14-1（残り）
  - [x] 最初のバージョン 0.1.0 の公開（2026-12-26）
  - [x] リリース PR とタグ付けの自動化（[ADR 039](adr/039-release-tags-per-product.md)）
  - [x] npm・GitHub・octo-sts の初回設定（[release-cli.md](guides/release-cli.md)）
  - [ ] 実際の IAP 環境と、macOS / Windows のキーチェーン・ブラウザ起動での動作確認
- 14-2: ブラウザログインは 14-1 に統合した（以降の番号は変えない）
- 14-3: MCP サーバー
  - [x] `seiton mcp`（stdio）とユーザードキュメント（`cli/agents.md`）
  - [x] 0.2.0（2026-12-29）と 0.3.0（2026-12-30）の公開
  - [ ] 実際の MCP クライアント（Claude Code など）での動作確認
- 14-4: 運用機能
  - [x] ブラウザログインを短命なアクセストークン + リフレッシュトークンにする（[ADR 029](adr/029-cli-refresh-tokens.md)）
  - [x] 再ログインとログアウトでの古いトークンの失効（トークンのセルフインベントリは行わない。[ADR 028](adr/028-api-tokens-outside-inventory.md)）
  - [x] `credential list` の `identifierHint` フィルタ
  - [x] API トークンごとのレート制限（[ADR 038](adr/038-api-token-rate-limit.md)）

### その他

- [ ] Google Cloud キーレス連携のセルフインベントリ対応と移行導線（[spec-gcp-keyless.md](specs/spec-gcp-keyless.md) K3 以降）
- [ ] Anthropic のキーレス連携（[spec-anthropic-keyless.md](specs/spec-anthropic-keyless.md)、[ADR 015](adr/015-anthropic-workload-identity-federation.md)）。実装は済み、既定では無効。実際の Anthropic 組織で動作を確かめてから有効にする（同 §8）
- [ ] Anthropic の Usage API による最終使用日時（[spec-inventory-lifecycle.md](specs/spec-inventory-lifecycle.md) Phase D-2）
- [ ] OpenAI の実際の組織に接続し、伏せ字の形式（自分自身のキーを特定できるか）と必要な権限を確かめる
- [ ] Devin のスキャンを実際の API で確かめる（公開仕様とモックだけで実装した。時刻の単位、削除済み service user のキー一覧の応答、必要なロールの権限）
- [ ] Secret Manager API を無効化したときに、シークレットが残るかの検証（人が行う。[#253](https://github.com/sota1235/seiton/issues/253)）
- [ ] Credential 側のスキャナ解決を、名前ではなく key で行う（[spec-location-service-type.md §11](specs/spec-location-service-type.md)）

スキャナの改善や不具合は [GitHub の issue](https://github.com/sota1235/seiton/issues) で管理する。

## 検知の候補

Inbox のタスクに種別を足す案。やるかどうかは決めていない。

| 候補 | 前提 |
| --- | --- |
| 長期間使われていない鍵 | AWS・Cloudflare・OpenAI は最終使用日時を取得済み。Anthropic は Phase D-2 が先 |
| 機密性が高いのに、ローテーション周期が未設定の鍵 | なし（データはそろっている） |
| 過剰な権限 | scanner で権限を集める必要があり、接続先に求める権限も増える |

## 既知の注意点

- `apps/web` の tsconfig は `exactOptionalPropertyTypes: false`（NextAuth v5 との互換のため）
- 各 Dockerfile は、リポジトリのルートをビルドコンテキストにする
- `apps/slack-app` は `@seiton/db` に依存しない。データの操作は web の Internal API を通す
- Internal API の認証は、どの環境でも共有シークレット（`INTERNAL_API_SECRET`）を使っている
- 新しいリソースやアクションの権限は `packages/shared/src/authorization.ts` に足す
- ユーザーのロールは Auth.js のセッション（`session.user.role`）に入り、リクエストのたびに DB の最新の値へ更新する。型は `next-auth.d.ts` で拡張している
- Terraform（`sota1235_terraform`）
  - `google_sql_database_instance` で `db-f1-micro` などの shared-core を使うときは、`settings.edition = "ENTERPRISE"` を明示する（既定の `ENTERPRISE_PLUS` は非対応）
  - `google_cloud_run_v2_service` / `google_cloud_run_v2_job` の `deletion_protection` は既定で `true`。tainted からの置き換えでは先に `false` への更新が要るため、`terraform untaint` してから変更を適用する
  - `google_sql_user`（PostgreSQL）はパスワードが必須。`random_password` で生成し、tfstate に平文が残ることは許容する
