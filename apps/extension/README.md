# @seiton/extension — seiton sync

API による自動スキャンが困難な SaaS（例: Notion）の管理画面から、credential を seiton へ半自動同期する Chrome 拡張（Manifest V3 / [WXT](https://wxt.dev)）。

## 仕組み

1. 管理者が対象 SaaS の管理画面（Notion の Connections `https://app.notion.com/developers/connections`、個人用アクセストークン `https://app.notion.com/developers/tokens`、旧 My integrations）を開き、拡張 popup の「このページをスキャン」を押す。対象のページではツールバーのアイコンが灰色の枠から緑の塗りに変わる
2. background が extractor content script をそのタブにオンデマンド注入し、サイトアダプタが DOM から候補（表示名・外部 ID・マスクヒント）を抽出する
3. popup が `POST /api/extension/sync/preview` の差分（新規 / 更新 / 変更なし / 重複疑い / 消失）を表示し、ユーザーが同期対象を承認する
4. 承認された候補のみ `POST /api/extension/sync/apply` で書き込まれる

常駐 content script は持たない。ページの読み取りは `activeTab` + ユーザー起点の注入のみで行う。認証は seiton の NextAuth セッション Cookie に相乗りし、サーバー側は Origin allowlist（既定はこの拡張の固定 ID のみ。`EXTENSION_ALLOWED_ORIGINS` で置き換え可）+ カスタムヘッダで CSRF を防ぐ。seiton の接続先はオプションページで実行時に切り替えられる（`optional_host_permissions`、後述）。

## セキュリティ契約（最重要）

**シークレット全文を送信・保存してはならない。** 多層防御:

1. `identifierHint` は branded type `MaskedHint`。`lib/sanitize.ts` の `sanitizeHint()`（末尾4英数字のみ）だけが生成できる
2. アダプタは reveal ボタンを操作しない・input の `.value` を読まない・マスク表示（`•` 等を含む）のテキストしか拾わない
3. 送信前に Zod スキーマ（`schemas/sync-payload.ts`、`.strict()` + hint 最大8文字）で検証
4. サーバー側でも同じ検証 + シークレット形状パターンの拒否（422）

新しいアダプタを書くときは、この契約を守っていることを fixture テスト（reveal 済みシークレットを含む DOM でも全文が出力に含まれない）で必ず証明すること。

## アダプタの追加方法

1. `src/adapters/<id>/index.ts` に `SiteAdapter` を実装（`src/adapters/types.ts` の契約コメント参照）
2. `__fixtures__/*.html` と `<id>.test.ts` を追加
3. `src/adapters/registry.ts` に1行追加
4. 対象サービスがプリセットにない場合は `packages/db/src/seeds/service-presets-catalog.ts` に追加

セレクタを変更したらアダプタの `version` と `package.json` の `version` を上げ、日付付きの新 fixture を追加して旧 fixture は回帰テストとして残す。

Notion の現行一覧ページ（`app.notion.com/developers/connections`）はテーブル構造で、行に ID もマスク済みシークレットも出ない。そのため externalId は「ワークスペース/名前」、identifierHint は null になる（`docs/specs/spec-extension-sync.md` §5.3）。1 件だけを表示する詳細ページは `detailPages` に書く。消失を判定せず、同期済みのキーの更新だけに使う。

## アイコン

対象のページ（アダプタの `listPages` と `detailPages`）でのアイコンの切り替えは、`chrome.declarativeContent` のルールで行う（`src/lib/target-page-icon.ts`）。判定は Chrome が行い、拡張はページの URL も内容も読まない。アダプタを追加すれば自動で対象になる。

元の画像は `assets/*.svg`。変更したら `public/icon/`（16 / 32 / 48 / 128px）と `public/icon-target/`（16 / 32px）の PNG を書き出し直す。

## 同期の案内

popup の「同期の案内を表示する」かオプションページでオンにすると、対象のページの右上にカードが出る（既定はオフ）。オンにするときに SaaS への権限を要求する。出す条件とセキュリティ上の決まりは `docs/specs/spec-extension-sync.md` §2.1・§3.3 を参照。

- `src/lib/prompt-controller.ts` — 出すか消すかの判断（background）
- `src/lib/sync-prompt.ts` — 出す時期の判定と記録
- `src/entrypoints/prompt.content.ts` / `src/lib/prompt-card.ts` — ページに注入するカード

## 開発

```bash
pnpm --filter @seiton/extension run dev:chrome   # HMR 付き開発（Chrome が起動する）
pnpm --filter @seiton/extension run build        # .output/chrome-mv3/ に本番ビルド
pnpm --filter @seiton/extension run zip          # 手元で確かめるための zip
pnpm extension:package                           # web の画面から配る zip を apps/web/public/extension/ に作る
pnpm --filter @seiton/extension run test         # Vitest（アダプタは fixture ベース）
```

## 配布

利用者は web の Integrations の「Chrome 拡張」タブからダウンロードする。zip は web の Docker イメージのビルドで作られる（`docs/specs/spec-extension-sync.md` §6）。

**拡張の動作を変えたら、`package.json` の `version` を上げること。** popup は、接続先が配っているバージョンより古いときに更新の案内を出すため、上げないと利用者に届かない。

## ビルドの設定

環境変数なしでビルドした拡張は、環境変数なしの seiton にそのまま接続できる。接続先の URL だけは、オプションページで利用者が入力する。

ビルド時の環境変数（いずれも省略可）:

| 変数 | 説明 |
|---|---|
| `WXT_SEITON_ORIGINS` | ビルド時に事前付与しておく seiton の Origin（カンマ区切り）。デフォルト `http://localhost:3000/*`。**通常は不要** — 接続先はオプションページで保存した時点で `optional_host_permissions` により実行時に許可を要求するため、staging / prod へ切り替えるのにビルドし直す必要はない |
| `WXT_EXTENSION_KEY` | 拡張 ID を固定する manifest `key`（公開鍵）。デフォルトは `src/lib/extension-id.ts` の値で、拡張 ID は `ooekohaokclpmkoofgilidblkdekfceb` になる。空文字を指定すると `key` を入れない。変更した場合はサーバーの `EXTENSION_ALLOWED_ORIGINS` にその ID を設定する |

### 接続先の切り替え（実行時）

1. 拡張のオプションページで seiton の URL を入力して「保存」
2. Chrome がその Origin へのアクセス許可ダイアログを出すので許可する（`lib/permissions.ts`。許可は永続し、静的な host_permissions と同じく Cookie 送信・CORS 免除が効く）
3. popup 側でも未許可を検知すると「アクセスを許可」ボタンを出す

`optional_host_permissions` は `https://*/*` / `http://localhost/*` / `http://127.0.0.1/*` を宣言しているが、任意権限はインストール時の警告には出ず、実際に要求した Origin だけが許可される。これに合わせて、オプションページの URL 検証（`lib/origin.ts`）も平文 http は localhost / 127.0.0.1 のみ受け付ける（manifest 側の一覧は同ファイルの `LOCAL_HTTP_HOSTNAMES` から生成される）。

## 手動 E2E（staging）

1. `pnpm --filter @seiton/extension run build`
2. `chrome://extensions` → デベロッパーモード → 「パッケージ化されていない拡張機能を読み込む」→ `.output/chrome-mv3/` を選択し、拡張 ID が `ooekohaokclpmkoofgilidblkdekfceb` であることを確認する
3. 拡張のオプションページで接続先を staging の URL に変更して保存し、アクセス許可ダイアログを許可する
4. seiton にログイン → Settings で Notion プリセットを有効化 → Notion の Connections（`app.notion.com/developers/connections`）を開き、アイコンが緑に変わることを確認 → popup からスキャン → プレビュー → 同期 → seiton の Inventory に反映されることを確認
5. オプションページで Notion の案内をオンにする → 同期していないほうの一覧ページを開き、右上にカードが出ることと、「同期を確認」で popup が開くことを確認する
