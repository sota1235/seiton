# 仕様書: 1Password インテグレーション（選択的アイテム同期）

> ステータス: ドラフト（未実装）— API 調査済み・設計提案段階。論点は §13 参照
> 最終更新: 2026-08-22

## 1. 背景と目的

### 背景

1Password は API キー・サービスアカウントキー等の NHI の「置き場」として広く使われている。seiton には既に `1Password` サービスプリセット（Location タイプ `Vault Item`）が存在するが、現状は手動登録のみで、自動スキャンによる棚卸しができない。

**調査の結論: 1Password の自動インテグレーションは実装可能である**（§2）。1Password Service Accounts と公式 JavaScript SDK（`@1password/sdk`）を用いることで、追加インフラなしに Vault 内アイテムのメタデータを取得できる。

### 目的

- 1Password を GitHub / AWS / Google Cloud / Cloudflare に続く自動スキャン対象インテグレーションとして追加する
- 1Password Vault 内のアイテムを `identity_locations`（Location タイプ: `Vault Item`）として自動棚卸しする
- **同期対象はユーザーが明示的に選択したアイテムのみとする**（§4）。1Password には NHI と無関係なアイテム（個人ログイン・社内 Wiki のパスワード等）が大量に存在するため、全量同期は棚卸しのノイズになり管理が破綻する

### 非目標

- アイテムのシークレット値の取得・保存（設計ルール「NHI の値は DB に保存しない」に従い、メタデータのみ扱う。採用する API もメタデータのみ返すものを使う）
- 1Password 側のアイテムの作成・更新・削除（読み取り専用連携）
- Events API によるアイテム利用状況（誰がいつ参照したか）の取得（将来検討、§13）
- タグベースの同期対象指定（将来検討、§13）
- Connect Server / SCIM ブリッジ連携

---

## 2. 1Password API の調査結果

### 2.1 連携方式の比較

| 方式 | 概要 | 評価 |
|---|---|---|
| **Service Accounts + 公式 SDK**（採用） | 1Password.com に対しトークン 1 つで認証するマシンアカウント。公式 SDK（JS / Python / Go）から Vault・アイテムを読み取れる | ✅ 追加インフラ不要。ユーザーのセットアップはトークン発行のみ。Vault 単位でアクセス権を絞れる |
| Connect Server | 顧客環境に自前ホストする REST API サーバー | ❌ 顧客側にサーバー運用を要求することになり、SaaS であるseiton のセットアップ体験として非現実的 |
| 1Password CLI（`op`） | CLI バイナリ経由の操作 | ❌ スキャナのコンテナイメージにバイナリ同梱が必要。SDK で同等の操作が可能なため不要 |
| Events Reporting API | 監査イベント（アイテム参照・変更履歴等）の取得専用 | 対象外（アイテム一覧は取得できない）。将来のリスク評価 enrichment 候補 |

### 2.2 Service Accounts の仕様（seiton に関係する範囲）

- 認証はトークン（`ops_` プレフィックス）1 つ。SDK の `createClient({ auth: token })` に渡す
- **アクセス権は Vault 単位**で付与する。トークン発行時に対象 Vault と権限（`read_items` 等）を選択する
- **Private / Employee Vault にはアクセスできない**（1Password 側の仕様）。個人の秘密情報が誤って同期される事故は構造的に起きない
- Service Account の権限・Vault アクセスは**発行後変更できない**（変更するにはトークンを再発行する）。→ Vault の追加・削除はトークンのローテーション（既存の `PUT /api/integrations/:id/credential`）で対応する
- 全プランで利用可能（レート上限はプラン依存、§2.4）

### 2.3 SDK で取得できるデータ

`@1password/sdk`（JS）の読み取り系 API:

| API | 戻り値 | シークレット値 |
|---|---|---|
| `client.vaults.list()` | `VaultOverview[]`: `id` / `title` / `description` / `activeItemCount` / `createdAt` / `updatedAt` | 含まない |
| `client.items.list(vaultId)` | `ItemOverview[]`: `id` / `title` / `category` / `vaultId` / `tags` / `websites` / `state`（Active / Archived）/ `createdAt` / `updatedAt` | **含まない** |
| `client.items.get(vaultId, itemId)` | `Item`（フィールド値を含む完全体） | 含む — **本連携では使用しない** |

`items.list()` がメタデータのみを返すことは公式 SDK の型定義で確認済み。スキャナ・Web API とも `items.get()` は呼ばないため、シークレット値が seiton のプロセスに載ることはない。

### 2.4 レート制限

- 時間あたり（60 分窓・read / write 独立）と日次の上限があり、プラン（Individual / Teams / Business）で異なる
- Business の場合: **10,000 リクエスト/日/Service Account、50,000 リクエスト/日/アカウント**
- 本連携の消費量はスキャン 1 回あたり「対象 Vault 数」回の read（`items.list()` は Vault 単位で 1 回）+ 同期対象設定 UI の閲覧分のみ。日次スキャンで Vault 100 個でも 100 read/日であり、最小プランでも問題にならない
- 上限超過時はエラーが返り、窓のリセットまで待つ必要がある。スキャナはこれを通常のフェッチ失敗（§6.5）として扱う

### 2.5 実行環境

- SDK は Rust コア（WASM）を含む npm パッケージで、Node.js で動作する。Cloud Run Jobs（scanner）・Cloud Run（web、手動スキャンとVault 一覧 API）双方で利用可能
- `1password.com` へのアウトバウンド HTTPS が必要

---

## 3. 概要

```
① 接続                       ② 同期対象の選択                  ③ スキャン
POST /api/integrations       GET .../onepassword/vaults        scanOnePasswordIntegration
  type: onepassword          GET .../vaults/:id/items            │ 選択済みアイテムを
  Service Account Token   →    （メタデータのみ・live 呼び出し）  │ Vault 単位で items.list
  → credentials DB へ暗号化   PUT .../onepassword/sync-targets    ▼
  → 管理レコード自動生成       → onepassword_sync_targets へ保存  identity_locations
    （セルフインベントリ）                                        （type: Vault Item）
```

- 接続しただけでは何も同期されない。**同期対象アイテムを選択して初めてスキャン対象になる**
- スキャンは既存スキャナの共通フロー（upsert + `softDeleteMissingLocations`）に従う
- 発見したアイテムは Location のみ生成する。`identity_credentials` は生成しない（§6.4）

---

## 4. スコープ設計（選択的アイテム同期）

本連携の核心。既存インテグレーションのスコープ指定（GCP の organizationId/projectId、AWS の region 等）はいずれも「粗い単位で全量」だが、1Password では**アイテム単位のオプトイン**を採用する。

### 4.1 二層のスコープ

| 層 | 誰が制御 | 単位 | 役割 |
|---|---|---|---|
| 1Password 側 | 1Password 管理者（トークン発行時） | Vault | Service Account がそもそも見える範囲を最小化する（最小権限）。Private Vault は構造的に対象外 |
| seiton 側 | seiton ユーザー（同期対象設定 UI） | **アイテム** | 見える範囲の中から棚卸し対象を明示的に選ぶ |

ドキュメント（ユーザー向け）では「スキャン専用の Service Account を作成し、NHI を保管している Vault のみに `read_items` 権限で絞る」ことを推奨手順とする。

### 4.2 選択単位の検討

| 案 | 内容 | 判断 |
|---|---|---|
| **アイテム明示選択**（採用） | UI で Vault → アイテムを個別にチェックして登録 | ✅ 「棚卸し対象として意図されたものだけが載る」ことを seiton 側で保証・監査できる |
| Vault 全量同期 | 選択した Vault の全アイテムを同期 | ❌ NHI 専用 Vault を運用できている組織は少なく、ノイズ流入で管理が破綻する（本仕様の動機そのもの）。ただし UI の「Vault 内全選択」チェックで実質同等の操作は可能（§8.2） |
| タグベース | 1Password 側で特定タグ（例: `seiton`）を付けたアイテムのみ同期 | 見送り（将来検討）。運用は楽だが、同期対象の変更が 1Password 側の操作で暗黙に起き、seiton 側で誰が・いつ変えたか追跡できない。タグの付け間違いで対象から静かに脱落するリスクもある |

### 4.3 選択後の挙動

- **新規アイテムは自動で同期対象にならない**。Vault にアイテムを追加しても、UI で明示的に追加するまでスキャンされない（オプトイン原則）
- **選択解除したアイテムの Location は次回スキャンで削除済み（soft-delete）になる**。AWS のリージョン変更と同じ挙動であり、UI に同趣旨の警告を表示する（§8.2）
- 1Password 側でアイテムが削除・アーカイブされた場合も、次回スキャンで削除済みになる（`items.list()` は Active のみ取得する）
- 選択済みだが 1Password 側に存在しないアイテムの選択行（`onepassword_sync_targets`）は自動削除しない。UI 上で「未検出」として表示し、ユーザーが整理できるようにする

---

## 5. データモデル

### 5.1 サービスプリセットの変更

既存の `1Password` プリセット（`packages/db/src/seeds/service-presets-catalog.ts`）に `integrationType: 'onepassword'` を追加する。これにより接続時の `autoActivateForIntegration(orgId, 'onepassword')` でサービスが自動アクティベートされる。

- keyTypes（`Service Account Token` / `Connect Token` / `Events API Token`）・locationTypes（`Vault Item` / key `onepassword_vault_item`）は既存のまま
- シード変更のため、staging デプロイは `skip_migration=false` で実行すること

### 5.2 `integrations` テーブル

新規カラムなし。`type = 'onepassword'` の行として登録する。

`config`（非秘密・組織メンバー全員に返る）:

| キー | 型 | 説明 |
|---|---|---|
| `onepasswordAccountUrl` | string / 省略可 | 1Password Web アプリの URL（例: `https://my.1password.com`）。Location の `config_url` 生成にのみ使用（§6.3）。未設定なら `config_url` は null |

`PUBLIC_INTEGRATION_CONFIG_KEYS`（`packages/credentials-db/src/public-config.ts`）と `integrationConfigSchema`（`apps/web/src/lib/integration-schemas.ts`）の両方に `onepasswordAccountUrl` を追加する（両者の同期はテストで担保済みの既存機構に乗る）。上限: `.max(2048)`（URL）。

### 5.3 認証情報（credentials DB）

```ts
// packages/credentials-db/src/types.ts
export type OnePasswordCredentialPayload = {
  type: 'onepassword'
  serviceAccountToken: string
}
```

- `readOnePasswordCredential()` を `credential-reader.ts` に追加
- トークンの形式検証・正規化は `packages/shared/src/onepassword-service-account-token.ts` を新設し、`cloudflare-api-token.ts` の構成を踏襲する（`MAX_LENGTH`、エラーコード union と日本語メッセージの単一ソース、`normalizeOnePasswordServiceAccountTokenDetailed()`、SHA-256 フィンガープリント関数）
  - 形式: プレフィックス `ops_` + base64url。`MAX_LENGTH = 4096`（実測 1KB 程度の 2〜3 倍）
  - `node:crypto` 依存のため client 向け barrel（`index.ts`）から re-export しない（サブパス import）
- 接続時の疎通確認は行わない（既存インテグレーションと同様、形式チェックのみ）。接続直後に同期対象設定 UI が `vaults.list()` を呼ぶため、トークン不正はその時点で顕在化する

### 5.4 新テーブル `onepassword_sync_targets`

同期対象アイテムの選択を保存する専用テーブル。`integrations.config`（jsonb）への保存は、(a) 選択が数百件になり得てサイズ規律がない、(b) 変更の監査証跡を残せない、(c) strict allow-list の設計意図（接続設定のような少数の静的キー）に反する、ため不採用（§13 #3）。

```typescript
// packages/db/src/schema/onepassword-sync-targets.ts
export const onepasswordSyncTargets = pgTable('onepassword_sync_targets', {
  id: uuid('id').primaryKey().defaultRandom(),
  organizationId: uuid('organization_id').notNull().references(() => organizations.id),
  integrationId: uuid('integration_id').notNull()
    .references(() => integrations.id, { onDelete: 'cascade' }),
  vaultId: varchar('vault_id', { length: 36 }).notNull(),      // 1Password Vault UUID（26 文字）
  vaultName: varchar('vault_name', { length: 200 }).notNull(), // 表示用キャッシュ。スキャン時に更新
  itemId: varchar('item_id', { length: 36 }).notNull(),        // 1Password Item UUID（26 文字）
  itemTitle: varchar('item_title', { length: 200 }).notNull(), // 表示用キャッシュ。スキャン時に更新
  createdByUserId: uuid('created_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => [
  unique().on(t.integrationId, t.itemId),
  index().on(t.organizationId, t.integrationId),
])
```

- `vaultName` / `itemTitle` はあくまで UI 表示用のキャッシュ。真実は 1Password 側にあり、スキャン・選択保存のたびに上書きする
- 1 インテグレーションあたりの選択上限は **1,000 件**（Zod でバリデーション）。レート消費と UI の実用性を鑑みた上限であり、超える運用は想定しない
- CRUD は `packages/db/src/services/` にサービス関数を新設し、Route Handler から直接操作しない（既存方針に従う）。選択の入れ替えは `db.transaction()` で全置換する

### 5.5 `identity_locations` への書き込み

| カラム | 値 |
|---|---|
| `integrationId` | 当該インテグレーション |
| `serviceId` / `typeId` | `resolveLocationType(orgId, 'onepassword_vault_item')` で解決 |
| `identifier` | `onepassword_vault_item:{vaultId}:{itemId}`（UUID ベースで安定。リネームに影響されない） |
| `path` | `{vaultName}/{itemTitle}`（表示用。スキャンごとに最新化） |
| `configUrl` | `{onepasswordAccountUrl}/vaults/{vaultId}/allitems/{itemId}`。`onepasswordAccountUrl` 未設定なら null |
| `rawMetadata` | `{ vaultId, itemId, category, tags, websites, itemCreatedAt, itemUpdatedAt }`（`ItemOverview` の非秘密メタデータのみ） |

### 5.6 マイグレーション

`packages/db/drizzle/0021_onepassword_integration.sql`（採番は実装時点の最新に追随）:

1. `onepassword_sync_targets` テーブル作成
2. プリセット変更（`integration_type`）はシードで反映されるため DDL 不要

スキーマ変更に伴い `pnpm db:erd` で `docs/erd.svg` を再生成し同一 PR に含める。

---

## 6. ビジネスロジック

### 6.1 接続時（POST /api/integrations）

既存フローに乗る:

1. Zod パース（`onepasswordCredentialSchema` を `credentialSchema` union に追加）
2. `normalizeCredentialInput` でトークン形式検証
3. `integrations` INSERT + `storeCredential`（AES-256-GCM）
4. `autoActivateForIntegration(orgId, 'onepassword')`
5. `syncManagedInventoryForIntegration(...)` — §6.2

### 6.2 管理レコード（セルフインベントリ）

Service Account Token は seiton が預かる秘密情報であるため、`spec-integration-credential-self-management.md` §3 の原則に従い管理レコード生成の対象とする。

| 項目 | 値 |
|---|---|
| Credential | service = `1Password` / keyType = `Service Account Token`（プリセット既存） |
| `identifier_hint` | **トークン値の SHA-256 フィンガープリント**（base64・44 文字）。トークン ID は値からオフラインで導出できないため Cloudflare と同方式 |
| `sensitivity_level` / `rotation_period_days` | `high` / `90`（既存の預かりキーと同一ポリシー） |
| `config_url` | `{onepasswordAccountUrl}/developer/infrastructure/serviceaccounts`（accountUrl 未設定なら null） |
| Location | service = `seiton` / type = `Integration Credential Store`（既存） |

**§5.7（スキャナとの重複排除）の検討**: 本スキャナが列挙するのは「Vault 内アイテム」であり、1Password の Service Account 一覧は SDK から取得できない（列挙 API がない）。つまりスキャナが預かりトークン自身を再発見する経路が存在せず、Cloudflare で必要だった自己除外ロジックは**不要**。

### 6.3 スキャン（`jobs/scanner/src/onepassword.ts`）

`scanOnePasswordIntegration(integrationId, organizationId): Promise<ScanResult>`。既存スキャナの共通形に従う（`cloudflare.ts` をテンプレートとする）。fetch 層は `onepassword-fetch.ts` に分離し、SDK 呼び出しをモック可能にする。

```
1. integration ロード・type 検証
2. readOnePasswordCredential() → 無ければ throw
3. autoActivateForIntegration(orgId, 'onepassword', { actorType: 'system' })
4. resolveLocationType(orgId, 'onepassword_vault_item') → null なら warn してスキップ（throw しない）
5. onepassword_sync_targets を全件ロードし vaultId でグループ化
   └ 0 件なら found=0 で正常終了（接続直後・未設定の状態）
6. Vault ごとに items.list(vaultId)（read 1 回/Vault）
   └ 選択済み itemId の集合でフィルタ（選択判定は fetch 層で行い、
      ヒットしたものは typeId 解決の成否によらず seenIdentifiers に積む）
7. db.transaction:
   - (integrationId, typeId, identifier) で upsert
     INSERT → created++ / UPDATE → { lastSeenAt, path, configUrl, rawMetadata, deletedAt: null }
   - onepassword_sync_targets の vaultName / itemTitle キャッシュを最新化
   - softDeleteMissingLocations(tx, { integrationId, seenIdentifiers, excludeConditions })
8. credentialsCreated = 0（§6.4）
```

`jobs/scanner/src/index.ts` の dispatch に `onepassword` 分岐を追加し、`location-config-url.ts` に `ONEPASSWORD_VAULT_ITEM` の case を追加する。

### 6.4 Location のみ生成し、Credential は生成しない

1Password のアイテムは「他サービスの NHI の**置き場**」であり、アイテム自体が発行元サービスのキーである。スキャナはどのサービスのどのキーかをメタデータから確実には判定できない（タイトルは自由記述）ため、**スキャンでは `identity_credentials` を生成せず Location のみ登録する**。Credential との紐付け（`nhi_links`）は既存のノート・エンリッチメントフローでユーザーが行う。

### 6.5 エラー処理（部分失敗と soft-delete の安全性）

`docs/spec-jobs.md` §2.5 の三層ルールに従う:

| 失敗 | 扱い |
|---|---|
| 同期対象一覧（`onepassword_sync_targets`）のロード失敗 | throw（分母が定まらない） |
| ある Vault の `items.list()` 失敗（権限剥奪・レート超過・404 等） | `logScannerError` で warn し、`notLike('onepassword_vault_item:{vaultId}:%')`（`escapeLikePattern` 適用）を `excludeConditions` に積んで soft-delete から除外。**全 Vault が失敗した場合のみ throw** |
| SDK クライアント初期化失敗（トークン失効等） | throw（scan_logs に failed + lastError） |

Vault 単位の失敗は「アクセスできなくなった」だけで「アイテムが消えた」ではないため、削除扱いにしない。トークン再発行で Vault が減った場合、その Vault は `items.list()` がエラーになり続けるが上記により Location は残る。意図的に対象から外す場合は UI で選択解除する（→ 次回スキャンで削除済み化）。

### 6.6 レート制限方針

- スキャンの read 回数は Vault 数と同数であり、ページネーション・スロットリング機構は初期実装では不要（`items.list()` は全件返す）
- レート超過エラーは §6.5 の Vault 単位失敗として扱う。リトライはしない（次回スキャンに委ねる）
- 同期対象設定 UI の live 呼び出し（§7）も同一トークンの消費となるため、Web API 側で 1 リクエスト = 1 SDK 呼び出しに留め、ポーリングは行わない

---

## 7. API への影響

| エンドポイント | 変更 | 説明 |
|---|---|---|
| `POST /api/integrations` | 拡張 | `type: 'onepassword'` を受け付ける（credential = Service Account Token、config = `onepasswordAccountUrl?`） |
| `PUT /api/integrations/:id/credential` | 拡張 | トークンのローテーション（Vault アクセス範囲の変更もこれで行う）。管理レコードの hint（フィンガープリント）も更新される |
| `GET /api/integrations/:id/onepassword/vaults` | **新設** | SDK `vaults.list()` を live 呼び出しし `[{ id, title, activeItemCount }]` を返す。同期対象設定 UI 用 |
| `GET /api/integrations/:id/onepassword/vaults/:vaultId/items` | **新設** | SDK `items.list(vaultId)` を live 呼び出しし `[{ id, title, category, tags, updatedAt }]` を返す。**シークレット値は取得しない** |
| `GET /api/integrations/:id/onepassword/sync-targets` | **新設** | 現在の選択一覧（`onepassword_sync_targets`） |
| `PUT /api/integrations/:id/onepassword/sync-targets` | **新設** | 選択の全置換。`{ targets: [{ vaultId, vaultName, itemId, itemTitle }] }`、上限 1,000 件。トランザクションで置換し監査ログを記録 |
| `POST /api/integrations/:id/scan` | 変更なし | 既存の dispatch が `onepassword` に対応するのみ |

- 「設定フォームのための選択肢を外部サービスから取得する」エンドポイントは既存インテグレーションに前例がない新設面。1Password 側エラー（401/403/429）は `502` + エラーコードで返し、UI が「トークンを確認してください」等を表示する
- live 呼び出し系はサーバー側（Route Handler）で credentials DB からトークンを読んで実行する。トークンがブラウザに渡ることはない

---

## 8. UI 設計

### 8.1 接続フォーム（`credential-forms.tsx` に `OnePasswordCredentialForm` を追加）

| 項目 | 必須 | 説明 |
|---|---|---|
| Service Account トークン | ✅ | `type="password"`。形式エラーは `@seiton/shared` のメッセージをそのまま表示 |
| アカウント URL | - | 例: `https://my.1password.com`。Location へのリンク生成に使用 |

- 冒頭に `<DocsLink slug="integrations/1password" />` を設置
- `create-integration-dialog.tsx`（`defaultDisplayNames` / type union / 分岐）、`available-integrations-section.tsx`（一覧 + アイコン）、`integration-card.tsx` / `integration-info.ts`（カード情報行: アカウント URL・同期対象数）への追加も併せて行う
- 接続完了後、「同期対象のアイテムを選択してください」への導線を表示する（未選択のままでは何も同期されないため）

### 8.2 同期対象設定ダイアログ（新規: `onepassword-sync-targets-dialog.tsx`）

`aws-config-dialog.tsx`（接続後に設定を編集する唯一の前例）に倣い、インテグレーションカードから開く。

- Vault 一覧（`GET .../vaults`）→ Vault を展開するとアイテム一覧（`GET .../vaults/:id/items`）をチェックボックスで表示。タイトル・カテゴリ・タグを表示し、検索ボックスで絞り込み可能
- Vault 単位の「すべて選択」チェックを提供する（ただし保存されるのはあくまでアイテム単位の明示選択であり、以後の新規アイテムは自動追加されない旨を注記）
- 既に選択済みで 1Password 側に存在しないアイテムは「未検出」バッジ付きで表示し、選択解除できる
- 保存時の警告（AWS の文言に倣う）: **「選択を解除したアイテムの Location は次回のスキャンで削除済みになります」**
- 保存 = `PUT .../sync-targets`（全置換）

### 8.3 Storybook

新規クライアントコンポーネント（フォーム・ダイアログ）は CSF3 + `tags: ['autodocs']` でストーリーを追加する（title: `Dashboard/Integrations/...`）。

---

## 9. 権限（RBAC）・監査ログ

- 接続・切断・認証情報更新・同期対象変更の権限は既存インテグレーションと同一とする
- `AUDIT_ACTIONS` に追加:

```typescript
'integration.onepassword.sync_targets.update'  // 同期対象の変更（追加/削除件数を metadata に記録）
```

接続・切断・ローテーションは既存の汎用アクションに乗る。監査記録はサービス層で行う（既存方針）。

---

## 10. リスク評価との関係

- Pub/Sub（`nhi-detected`）基盤は未整備のため、本連携も発行しない。基盤整備後にスキャナ共通の書き込みパスへ集約的に追加される想定であり、本連携固有の対応は不要
- 預かった Service Account Token の管理レコード（§6.2）は、リスク評価基盤の整備後、他の預かりキーと同様にローテーション期限等の評価対象となる
- 将来: Events Reporting API を使えば「同期対象アイテムが最近参照されているか」を取得でき、未使用 NHI の検出に活用できる（別トークン・別レート制限。§13）

---

## 11. ユーザー向けドキュメント

実装 PR に以下を含める（`docs/spec-user-docs.md` に従う）:

- `apps/web/content/docs/integrations/1password.md` を新設（`cloudflare.md` の構成を踏襲）
  1. Service Account の作成手順 — スキャン専用アカウントとし、**NHI を保管する Vault のみに読み取り権限**を付与することを推奨
  2. seiton への接続（UI ラベルを一字一句転記）
  3. 同期対象アイテムの選択手順と挙動（新規アイテムは自動追加されない・選択解除は削除済み化・アーカイブ/削除の反映）
  4. スキャン結果の見え方・トラブルシューティング（トークン失効・レート超過・Vault アクセス剥奪のエラー文言）
- `disconnect.md` に「1Password の場合」を追記
- CLAUDE.md のコード↔ドキュメント対応表に行を追加（`credential-forms.tsx`（1Password フォーム）/ `onepassword-sync-targets-dialog.tsx` / `jobs/scanner/src/onepassword*.ts` → `integrations/1password.md`）
- UI ラベルの用語を `prh.yml` に登録（「Service Account トークン」「同期対象」等）

---

## 12. テスト方針

| 種別 | 対象 |
|---|---|
| 単体（shared） | `onepassword-service-account-token.ts`: 正常形式・プレフィックス不正・長さ超過・フィンガープリント安定性 |
| 単体（scanner） | `onepassword.ts`: fetch 層（SDK）を `vi.mock` + `vi.hoisted` でモックし、選択フィルタ・upsert・キャッシュ更新・Vault 単位失敗時の `excludeConditions`・全 Vault 失敗時 throw・同期対象 0 件時の正常終了を検証 |
| 単体（db services） | `onepassword_sync_targets` の全置換トランザクション・上限バリデーション |
| E2E（apps/web） | 接続 → 同期対象選択 → 保存の一連フロー。1Password への live 呼び出しは `page.route()` で `/api/integrations/*/onepassword/**` をモック（サードパーティ非依存の原則）。選択解除時の警告表示も検証 |

---

## 13. 決定事項

| # | 論点 | 決定 | 理由 |
|---|---|---|---|
| 1 | 連携方式 | Service Accounts + 公式 JS SDK | 追加インフラ不要・トークン 1 つで完結。Connect Server は顧客側運用が必要で SaaS のセットアップ体験に不適。CLI はバイナリ同梱が必要で SDK に対する優位性なし |
| 2 | 同期単位 | アイテム明示選択（オプトイン） | 全量同期はノイズで管理が破綻する（本仕様の動機）。seiton 側で選択の意図と変更履歴を監査できる |
| 3 | 選択の保存先 | 専用テーブル `onepassword_sync_targets` | `integrations.config` は少数の静的キー前提の strict allow-list であり、数百件規模・変更監査が必要な選択リストには不適 |
| 4 | 新規アイテムの自動追随 | しない | オプトイン原則。自動追随は「気づかぬうちに同期対象が増える」ことになり選択制の意味が薄れる |
| 5 | 選択解除・1Password 側削除の反映 | 次回スキャンで soft-delete | 既存の `softDeleteMissingLocations` の意味論そのまま（AWS リージョン変更と同挙動）。UI に警告を表示 |
| 6 | スキャンでの Credential 生成 | しない（Location のみ） | アイテムがどのサービスのキーかをメタデータから確実に判定できない。誤登録の恒久化を避け、紐付けはユーザーのエンリッチメントに委ねる |
| 7 | 預かりトークンの `identifier_hint` | SHA-256 フィンガープリント（44 文字） | トークン ID をオフライン導出できない（Cloudflare と同方式）。スキャナが Service Account を列挙する経路がないため自己除外ロジックは不要 |
| 8 | シークレット値の取り扱い | `items.get()` を一切呼ばない | `items.list()` はメタデータのみ返す。値がプロセスに載る経路を作らない |
| 9 | `config_url` | アカウント URL の任意入力から生成 | SDK からアカウント URL を取得する確実な手段がないため。未入力なら null（既存の `buildLocationConfigUrl` は null 許容） |
| 10 | Vault アクセス範囲の変更 | トークン再発行（既存ローテーション API） | Service Account の権限は発行後変更できないという 1Password 側の仕様 |
| 11 | タグベース同期 | 将来検討 | 変更が 1Password 側で暗黙に起き seiton 側で追跡できない。まず明示選択で運用実績を作ってから、補助モードとして再検討 |
| 12 | Events API 連携 | 将来検討 | アイテム利用状況は未使用 NHI 検出に有用だが、別トークン・別スコープの独立した機能であり本仕様の範囲外 |

### 未解決論点（実装前に確認）

- レート制限の時間あたり上限の正確な数値はプラン別に公式ドキュメント（developer.1password.com/docs/service-accounts/rate-limits/）で最終確認する（本文 §2.4 の日次上限は Business プランの公表値）
- `@1password/sdk` のバージョン固定方針と、SDK が要求する Node.js 最小バージョンの CI イメージとの整合
- 選択上限 1,000 件の妥当性（初期ユーザーの Vault 規模を見て調整）
