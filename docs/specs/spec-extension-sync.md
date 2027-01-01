# Chrome 拡張による SaaS credential 半自動同期仕様

- ステータス: Phase A（MVP: Notion credential 同期）実装済み
- 関連: `apps/extension/README.md`（拡張の開発・配布手順）、`docs/specs/spec-unified-service.md`（サービス定義）

## 1. 背景・目的

seiton のデータ取得手段は scanner job（GitHub / AWS / Google Cloud）、Slack JIT Enrichment、Web UI 手動登録の3つだが、管理 API でキー一覧を取得できない SaaS（例: Notion）は手動登録しかなく棚卸しの網羅性が落ちる。

Chrome 拡張「seiton sync」は、管理者が SaaS 管理画面を開いた状態で拡張の同期ボタンを押すと、ページ上のキー一覧を DOM から抽出し、プレビュー確認（human-in-the-loop）を経て seiton に一括同期する。

## 2. アーキテクチャ

```
[SaaS 管理画面]              [apps/extension]                    [apps/web]
Notion My integrations ←注入─ background (scripting API)
  DOM 抽出（アダプタ）  ─候補→ popup: プレビュー / 差分表示 ─fetch→ /api/extension/*
                              ユーザーが承認 ✓                  (Cookie 認証 + Origin 検証)
                                                                  ↓ extension-sync-service（tx + 監査ログ）
                                                        identity_credentials / credential_sync_records
```

- 拡張は WXT（MV3）。常駐 content script なし。ページの読み取りは `activeTab` + ユーザー起点の `chrome.scripting.executeScript` 注入のみ。例外は、利用者がオンにした同期の案内（§2.1）
- 対象のページ（アダプタの `listPages` と `detailPages`）を開いている間は、ツールバーのアイコンを変える。`chrome.declarativeContent` のルールで Chrome が判定するため、SaaS への host_permissions は要らず、拡張はページの URL も内容も読まない。分かるのは対象のページかどうかだけで、未同期かどうかは示さない
- SaaS ごとの処理は `apps/extension/src/adapters/` のサイトアダプタに隔離。追加 = 1ディレクトリ + registry 1行

### 2.1 同期の案内

利用者がサービスごとにオンにすると、対象のページの右上に、同期を促すカードを出す。既定はオフ。決めた理由は [ADR 043](../adr/043-opt-in-sync-prompt.md)。

- オンにするのは popup かオプションページ。サービスの一覧ページの Origin への権限を要求し、権限の有無をそのままオン・オフとして扱う。オフにすると権限も返す
- background が `tabs.onUpdated` で読み込みとページ内遷移を検知し、出す時期ならカードを注入する。対象外のページに移ったら消す
- 出す時期は、一度も確認していないか、最後の確認から 30 日たったとき。「確認」は、同期したとき、またはプレビューに新規・更新・消失が 1 件もなかったとき（重複疑いは残っていてもよい）。読み取れない行があったときは、確認したことにしない
- スキャンしてもページを読み取れなかったとき（キーが 1 件もないときを含む）は、「閉じる」と同じく 7 日間出さない
- 同期した、閉じた、オフにしたときは、ほかのタブに出ているカードも消す
- 「閉じる」で 7 日間、「このページでは表示しない」でずっと出さない。どちらも、案内をオフにすると取り消される
- 記録は `chrome.storage.local` に、接続先・ユーザー・アダプタごとに置く。seiton には送らない
- カードは popup を開くだけで、開けなければツールバーのアイコンを押すよう伝える

## 3. セキュリティ

### 3.1 NHI 値の非保存（多層防御）

シークレット全文はどの層でも扱わない。ヒントは末尾4文字の英数字のみ:

1. 拡張: branded type `MaskedHint`（`sanitizeHint()` のみが生成可能）
2. 拡張: 送信前 Zod 検証（`.strict()`、hint は `/^[A-Za-z0-9]{1,8}$/`）
3. サーバー: ルートの Zod スキーマで同じ検証（`apps/web/src/app/api/extension/sync/schemas.ts`）
4. サーバー: サービス層でも hint 形状を再検証し `HINT_REJECTED` (422) で拒否
5. アダプタ契約: reveal 操作禁止・マスク表示テキストのみ読む。fixture テストで「reveal 済み全文が DOM にあっても出力に含まれない」ことを検証

### 3.2 認証・CSRF

- 認証は NextAuth セッション Cookie に相乗り（host_permissions を持つ拡張発リクエストは SameSite 制限・CORS の対象外）
- seiton の接続先は固定しない: manifest に `optional_host_permissions`（`https://*/*` 等）を宣言し、オプションページで URL を保存した時点で `chrome.permissions.request` によりその Origin だけ実行時に許可を得る（`apps/extension/src/lib/permissions.ts`）。実行時に付与された権限は静的な host_permissions と同じ扱いのため、staging / prod の切り替えにビルドし直しは不要
- `withExtensionAuth`（`apps/web/src/lib/extension-auth.ts`）が以下を検証:
  - `Origin` が許可リストに完全一致。既定は公開鍵で ID を固定した配布版の拡張（`DEFAULT_EXTENSION_ID`）のみで、サーバーの設定は不要。env `EXTENSION_ALLOWED_ORIGINS`（`chrome-extension://<id>` のカンマ区切り）を設定すると既定を置き換える
  - Chrome は拡張からの GET に `Origin` を付けないため、GET / HEAD に限り `Origin` なしも許可する（カスタムヘッダとセッションの検査は行う）
  - カスタムヘッダ `x-seiton-client: extension`（Web ページからは CORS preflight を通過できないため付与不可能）
  - 変更系は `Content-Type: application/json`
- `apps/web/src/proxy.ts` は `/api/extension/` をログイン画面へ転送せずに通す（401 を JSON で返すため）。デモモードの書き込み拒否は先に適用する
- キーの値とみられる文字列が入ったボディは、ほかの API と同じく `secretInputResponse` で拒否する
- API トークン（CLI）では呼べない（`sessionOnly`）
- 個人用のページの `source`（`notion-pat:<user ID>`）は、ログイン中のユーザーのものでなければ 403（`SOURCE_USER_MISMATCH`）で拒否する
- `configUrl` は画面のリンクになるため、https だけを受け付ける
- RBAC: apply は `inventory:create`（admin / member とも保持）

### 3.3 SaaS のページに出すカード

- カードはページ側のスクリプトから触れられる場所にある。同期の操作を置かず、組織名や件数も出さない。closed の Shadow DOM に描き、ページが作り出したクリック（`isTrusted` が false）には反応しない
- background は、seiton の API を呼ぶ要求を拡張自身の画面からだけ受け付ける。content script になりすまされても、承認なしに同期されない
- `cookies` は任意の権限で、接続診断の直前に得て、終わったら返す。診断が中断した場合と、必須だったバージョンから更新した場合に備え、ブラウザの起動時、拡張の更新時、SaaS への権限を求める直前にも返す
- `chrome.storage.local` は content script から読み書きできないようにする（`TRUSTED_CONTEXTS`）

## 4. API

すべて `withExtensionAuth` 配下。

| ルート | 内容 |
|---|---|
| `GET /api/extension/session` | whoami（user / organization / role）と、配布している拡張のバージョン（`latestExtensionVersion`。同梱していなければ null）。popup のログイン状態と更新の案内の表示用 |
| `POST /api/extension/sync/preview` | 読み取り専用の差分計算。候補ごとの disposition（`create` / `update` / `unchanged` / `possible_duplicate`）と、一覧から消えた `disappeared` を返す（消失を記録済みのものは含めない） |
| `POST /api/extension/sync/apply` | 承認済み `approvedExternalIds` の内容を書き込む。既知のキーの存在と消失は、承認の有無に関わらず記録する |

ペイロード上限は `EXTENSION_SYNC_LIMITS`（`packages/shared/src/extension-sync.ts`）で拡張・サーバー間共有。

エラーコード → HTTP: `SERVICE_NOT_ACTIVATED`/`DUPLICATE`/`NOT_SYNCED`/`AMBIGUOUS` → 409、`KEY_TYPE_NOT_FOUND`/`HINT_REJECTED` → 422、`BATCH_TOO_LARGE` → 413。

## 5. データモデル

### 5.1 credential_sync_records（マイグレーション 0054）

再同期の冪等性（重複 credential の作成防止）の正本。`identifier_hint` は衝突し得るためマッチングの正本にしない。

| カラム | 型 | 説明 |
|---|---|---|
| id | varchar(36) PK | cuid2 |
| organization_id | varchar(36) FK | |
| service_id | varchar(36) FK → services | |
| credential_id | varchar(36) FK → identity_credentials (CASCADE) | |
| source | varchar(50) | アダプタ ID（例: `notion`） |
| external_id | varchar(200) | SaaS 側のキー一意 ID |
| display_name | varchar(200) | SaaS 側の表示名（差分検知用） |
| adapter_version | integer | 抽出に使ったアダプタのバージョン |
| last_seen_at | timestamptz | 最後にスキャンで確認された時刻 |
| disappeared_at | timestamptz NULL | 全件スキャンから消えた時刻 |

UNIQUE (organization_id, service_id, source, external_id)。

### 5.2 同期セマンティクス（`packages/db/src/services/extension-sync-service.ts`、1トランザクション）

- sync record なし → `identity_credentials` INSERT（`name` と `purpose` の初期値 = 表示名、`enrichment_source: 'extension'`）+ 同期した人を管理者に登録 + sync record INSERT + 監査ログ `extension_sync.create`
- sync record あり → 機械管理フィールド（`identifier_hint` / `config_url` / `permissions` / `last_used_at`）のみ更新。人が編集する `name` / `purpose` / owner / `sensitivity_level` は**上書きしない**。監査ログ `extension_sync.update`
- `permissions` は `source: 'scanner'` の形で保存し、人が書いた権限（`source: 'manual'`）は上書きしない。`last_used_at` は前に進んだときだけ更新する。どちらも画面から読めなければ既存の値を残す
- 権限にシークレットらしい文字列（英数字と記号の 20 文字以上の連続）があれば、拡張とサーバーの両方で拒否する
- 全件スキャンに含まれない既知レコード → `disappeared_at` 記録のみ（**自動 revoke しない**）。監査ログ `extension_sync.disappeared`
- 読み取れない行があったスキャン（`partial: true`）では、消失を判定しない。読めなかっただけのキーを消失と誤るため
- 消失したキーが再び見つかれば `disappeared_at` を消し、preview では差分（`reappeared`）として示す
- 手動登録済み credential との重複疑い（同一サービス・keyType で hint が同じもの。hint が画面に出ない候補は名前が同じもの）は preview の `possible_duplicate` として警告し人が判断

## 5.3 Notion アダプタの制約（実ページ確認結果、2026-09）

現行の一覧ページ `https://app.notion.com/developers/connections` は `<table>`（列: コネクト / インストール可能なワークスペース / 認証の種類 / オーナー / 作成済み）で、**行ごとのリンクや ID が DOM に存在せず、シークレットのマスク表示も一覧には出ない**。このため:

- `externalId` は「ワークスペース/名前」の合成キー。名前を変更すると別キー扱い（新規 + 消失）になり、プレビューで人が判断する。同名のものは 2 件目以降に `#2` のような番号を付ける。並び順で決まるため、同名の片方を消すと取り違えることがある（作成日は「3日前」のように表示が変わるため使えない）
- `identifierHint` は null（一覧からは取れない）。`configUrl` は一覧ページの URL（詳細ページをスキャンすると置き換わる。後述）
- `keyTypeName` は「認証の種類」列の表示から決める（OAuth 系の文言なら `OAuth Access Token`、それ以外は `Internal Integration Secret`）
- 列見出しはロケール依存のため列の位置で扱う

#### 詳細ページ（`/developers/connections/<ID>`。2026-12 に実ページで確認）

一覧からは詳細ページの URL が分からないため、詳細ページをスキャンしたときに `configUrl` をその URL に置き換える（`notion-connection` アダプタ）。

- 名前（`h1`）とワークスペースから一覧と同じ `externalId` を作り、`source` も `notion` にする。ホストは `app.notion.com` にそろえる
- 1 件しか出ないため、常に `partial: true` で送り、消失を判定しない
- `detailPage: true` も送る。サーバーは同期済みのキーの更新だけを受け付け、未同期なら `NOT_SYNCED`、同名のものが複数あってどれか区別できなければ `AMBIGUOUS` で拒否する
- 今の `configUrl` が同期で得た URL の下の階層なら、置き換えない。一覧を同期するたびにリンクが一覧へ戻るのを防ぐ。消失を記録したキーが再び見つかったときは、同じ名前で作り直されたものかもしれないため置き換える
- API トークンも表示されるページなので、ワークスペースの欄だけを位置と並び順で確かめて読む。権限は一覧と文言が違い、交互に差分になるため読まない
- 同期の案内（§2.1）は出さない。更新日と最終使用日は、このページにも出ない

- 旧ページ（`www.notion.so/my-integrations`）は `externalId` が UUID で作り方が違うため、`source` を `notion-links` に分ける
- 旧ページの詳細ページは対象にしない（一覧にリンクがあるため）
- アイコンと名前は、文字数ではなく位置で見分ける（1 文字の名前や、複数の符号位置からなる絵文字があるため）
- 権限は名前の下の説明文から読む。一覧には更新日も最終使用日も出ない（作成日のみ）

### 個人用アクセストークン（`https://app.notion.com/developers/tokens`、2026-12 に確認）

列は 名前 / ワークスペース / 機能 / ステータス / 作成済み / 最終使用日。別アダプタ（`notion-pat`）で扱う。

- 「機能」を権限、「最終使用日」を `last_used_at` に同期する。キータイプは `Personal Access Token`
- 日付は日本語・英語の表示だけを解釈し、読めなければ同期しない
- 自分のトークンしか表示されないページのため、`source` を `notion-pat:<seiton の user ID>` にして利用者ごとに分ける。分けないと、別の人の同名トークンと混同し、別の人のトークンを「消失」と判定してしまう
- ID がないため `externalId` は「ワークスペース/名前@作成日」。作成日を含めるのは、入れ替え中に並ぶ同名のトークンを取り違えないため。それでも同じなら 2 件目以降に `#2` のような番号を付ける

## 6. 配布と更新

web の Integrations の「Chrome 拡張」タブ（`/integrations/extension`）から zip を配る。理由は [ADR 042](../adr/042-extension-zip-from-web.md)、利用者向けの手順は `apps/web/content/docs/integrations/chrome-extension.md`。

- `pnpm extension:package`（`apps/extension/scripts/package-for-web.mjs`）が、`apps/web/public/extension/` に `seiton-sync.zip` と `version.json` を作る。リポジトリには含めない。web の Docker イメージのビルドと、E2E のサーバーの起動時に実行する
- `version.json` は zip に入れた manifest から作り、画面と API はこれを読む。ファイルがなければ「配布していない」と表示する
- 配る zip には、接続先の権限（`host_permissions`）を入れない
- zip のダウンロードにはログインが要る（`proxy.ts` が `public/` にも効くため）。デモモードを除く
- popup は、`latestExtensionVersion` が自分の manifest の `version` より新しいときだけ案内を出す。自分のほうが新しい、または項目がない（古いサーバー）ときは出さない
- 拡張に変更を入れたら `apps/extension/package.json` の `version` を上げる。上げないと案内が出ない

## 7. 今後のフェーズ

- Phase B: 2つ目のアダプタ（汎用性検証）、パース失敗テレメトリ
- Phase C: `disappeared_at` の Inbox タスク化（`sync_disappeared`）、location 同期（`resolveLocationType` + manual location セマンティクス再利用）
- Phase D: Chrome Web Store 限定公開 / enterprise 配布、必要なら PAT 認証への移行
