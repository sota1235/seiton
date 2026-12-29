# ユーザー向けドキュメントのホスティング検討

- ステータス: 実装済み（§5 の初期スコープ。案A を採用）
- 関連: `docs/specs/spec-web.md`, `docs/specs/spec-credential-service-keytype.md`

## 1. 背景・課題

seiton はセットアップの難易度が高い。特にインテグレーション接続では、ユーザーが外部サービス側で複雑な事前作業（GitHub App の作成・権限設定、GCP サービスアカウントの作成・IAM ロール付与など）を済ませた上で、その成果物（Private Key、サービスアカウントキー JSON 等）をフォームに貼り付ける必要がある。

現状の UI にはこれを補助する情報がほぼない。

- `apps/web/src/app/(dashboard)/integrations/components/credential-forms.tsx`
  - GitHub: App ID / Private Key / Installation ID を要求するが、ヒントは「GitHub App からダウンロードした .pem ファイルの内容をそのまま貼り付けてください」の 1 行のみ。GitHub App の作成手順・必要な権限・Installation ID の確認方法の説明がない
  - GCP: サービスアカウントキー JSON と、組織 ID / プロジェクト ID の選択を要求するが、必要な IAM ロールの説明がない
- インテグレーション切断時に「プロバイダ側でキーを失効させる」必要がある旨の警告（`integration-overview.tsx` / `delete-integration-dialog.tsx`）も、具体的な手順への導線がない
- UI 全体に「ヘルプ」「ドキュメント」「ガイド」への導線が存在しない（初のドキュメントリンク導入となる）

そこで、一部機能についてユーザー向けドキュメントを用意し、プロダクト側（該当画面・ダイアログ）からリンクできるようにしたい。本ドキュメントはそのホスティング方式（本体と同居か分離か）を検討する。

## 2. 前提と要件

### 対象読者

- seiton を利用する組織の管理者・メンバー（= Web UI にアクセスできる人）
- 現時点で seiton は単一の staging 環境のみで、web は **Cloud IAP 配下**にある。つまり現在の読者は全員 IAP を通過できる

### 要件

| # | 要件 | 補足 |
|---|---|---|
| R1 | プロダクト UI の該当箇所からリンクできる | 安定した URL が必要 |
| R2 | デプロイ中の UI とドキュメントの内容が一致する | 画面の文言・フローを説明するため、バージョンずれが致命的 |
| R3 | スクリーンショット（外部サービスのコンソール画面等）を掲載できる | セットアップ手順に必須 |
| R4 | コード変更と同じ PR でドキュメントを更新・レビューできる | 陳腐化防止 |
| R5 | 運用コストが低い | 個人開発規模。新規インフラは極力増やさない |
| R6 | （将来）未ログイン・未契約ユーザーへの公開に移行できる | 現時点では不要だが、道を塞がない |

## 3. 選択肢の比較

比較した案と理由、別の方式へ移る条件は [ADR 004](../adr/004-host-user-docs-in-web-app.md) を参照。本書では、検討した案を次の名前で呼ぶ。

| 案 | 内容 |
|---|---|
| **案A（採用）** | `apps/web` の `/docs` ルートで配信する |
| 案B | モノレポ内に独立したドキュメントサイトを作る（Astro Starlight / VitePress 等） |
| 案C | 別リポジトリで管理する |
| 案D | 外部 SaaS を使う（GitBook / Notion 公開ページ等） |

## 4. 結論: 案A（apps/web 同居）を採用する

R2（デプロイ中の UI との一致）と R5（インフラを増やさない）を満たすため。将来は案B への移行がありうるので、コンテンツは frontmatter 付きのプレーン Markdown（§5.2）に留める。

## 5. 実装方針

### 5.1 ルーティングと認証

- ルート: `apps/web/src/app/docs/[...slug]/page.tsx` + 一覧用 `docs/page.tsx`
- `(dashboard)` ルートグループの**外**に置き、`src/proxy.ts`（Next.js 16 の middleware 相当。未ログインのページへのリクエストを一律 `/login` へリダイレクトしている）が使う `src/lib/page-access.ts` の `PUBLIC_PAGES` に `/docs` を入れる。IAP は通過済みだが Google ログイン・組織所属が未完了のユーザー（オンボーディング中）でも読める状態にする
- レイアウトはダッシュボードのサイドバーを持たない軽量なもの（ロゴ + ドキュメント目次）

### 5.2 コンテンツ

- 置き場所: `apps/web/content/docs/**/*.md`（frontmatter: `title`, `description`）
  - `docs/`（リポジトリルート）は開発者向けスペックの置き場として確立しているため使わない
- ビルド時に `generateStaticParams` で静的生成する。MDX は導入しない（React コンポーネント埋め込みの需要が出るまでプレーン Markdown + frontmatter で十分。移行容易性も高い）
- 画像（スクリーンショット）: `apps/web/public/docs/**` に配置
- **URL（slug）は契約として扱う**: UI からリンクされるため、リネイム時は `next.config.ts` の `redirects` を必ず追加する

### 5.3 レンダラ

既存の `markdown-content.tsx` は**流用しない**。あれは信頼できないユーザー入力（Note 本文）向けにハードニングされており、画像非表示・見出しの h4-h6 降格などドキュメント用途と相反する仕様を持つ。

代わりにドキュメント専用の `DocsMarkdown` コンポーネントを新設する。コンテンツはリポジトリ内の第一者コンテンツ（ビルド時に確定、ユーザー入力ではない）なので、画像・h1-h3・テーブルを許可してよい。既存依存（`react-markdown` + `remark-gfm`）をそのまま使う。

### 5.4 UI からのリンク

- 共通コンポーネント `DocsLink`（例: `<DocsLink slug="integrations/github" />`）を新設し、アイコン + 「セットアップ手順を見る」等のラベルで統一する
- **`target="_blank"` で開く**: 主な設置場所が入力途中のダイアログ（credential-forms 等）のため、遷移でフォーム内容を失わせない
- 設置候補（初期スコープ）:
  - `create-integration-dialog.tsx` / `credential-dialog.tsx` / `credential-forms.tsx`（GitHub / GCP の各フォーム冒頭）
  - `delete-integration-dialog.tsx` の切断確認ダイアログ（プロバイダ側キー失効手順へ）
  - `settings/services` 系ダイアログ（サービス / キー種別 / ロケーション種別の概念説明へ）

### 5.5 表記揺れの防止

ドキュメントは画面のラベルを引用して手順を説明するため、UI 側の文言が変わったときに追随し損ねると利用者を誤誘導する（実際にレビューで「ローテーション期限」と「ローテーション間隔（日）」の食い違いが見つかった）。

これを機械的に検出するため **textlint + textlint-rule-prh** を導入する。

- 辞書: リポジトリルートの `prh.yml`。**UI ラベルを正**とし、言い換えを誤りとして検出する
- 実行: `pnpm lint:docs`（`--fix` は `pnpm lint:docs:fix`）。CI の Lint ジョブでも実行する
- 対象は `apps/web/content/docs/**/*.md`。開発者向けスペック（`docs/`）は表現の自由度を優先して対象外とする
- 辞書には「意味は同じだが書き方が違う」ものだけを登録する。文脈で正しさが変わる語（例: フォーム項目名としての `Organization ID` と説明文中の「組織 ID」）は登録しない
- 既に正しい表記の一部に二重マッチする語（「棚卸し」に含まれる「棚卸」など）は否定先読みで除外する

なお「変数化して UI とドキュメントでラベルを共有する」案も検討したが、コンテンツがプレーン Markdown（将来の別サイト移行を容易にするための選択）であり定数を import できないため採用しない。辞書を単一の情報源とすることで同等の効果を得る。

### 5.6 運用ルール

- セットアップに関わる画面・フローを変更する PR では、対応する `apps/web/content/docs/` 配下のドキュメントを同時に更新する（CLAUDE.md に追記する）
- E2E: ドキュメントページの表示と、代表的な設置箇所（GitHub クレデンシャルフォーム）からのリンク到達を最低 1 本ずつカバーする

## 6. 初期コンテンツ（優先順）

| slug | 内容 |
|---|---|
| `integrations/github` | GitHub App の作成手順・必要な権限・Private Key の取得・Installation ID の確認方法 |
| `integrations/google-cloud` | サービスアカウント作成・必要な IAM ロール・キー JSON の取得・組織 ID / プロジェクト ID の使い分け |
| `integrations/aws` | 読み取り専用 IAM ポリシー / ロールの作成・信頼ポリシー・ロール ARN とリージョンの指定・スキャン範囲 |
| `integrations/disconnect` | 切断時にプロバイダ側で行うキー失効手順（GitHub / Google Cloud / AWS） |
| `settings/services` | サービス・キー種別・ロケーション種別の概念とプリセット / カスタムの違い |
| `inventory/manual-registration` | Credential / Location の手動登録手順（configUrl に貼る URL の説明を含む） |

## 7. 未決事項

- ドキュメントページを Storybook の対象にするか（presentational 部分のみストーリー化する方針に従うなら `DocsMarkdown` / `DocsLink` が対象）
- スクリーンショットの撮影・更新運用（外部サービスの UI 変更への追随をどう検知するか）
- 案B 移行時の公開ホスティング先の第一候補（GCS + Cloud CDN を `sota1235_terraform` で管理する想定だが、移行時に再検討）
