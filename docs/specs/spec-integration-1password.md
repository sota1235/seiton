# 仕様書: 1Password インテグレーション（選択的アイテム同期）

> ステータス: 実装済み（マイグレーション: `0023_onepassword_sync_targets.sql`）— 論点は §13 参照
> 最終更新: 2027-01-01

## 1. 背景と目的

### 背景

1Password は API キー・サービスアカウントキー等の NHI の「置き場」として広く使われている。seiton には既に `1Password` サービスプリセット（Location タイプ `Vault Item`）が存在するが、現状は手動登録のみで、自動スキャンによる棚卸しができない。

**調査の結論: 1Password の自動インテグレーションは実装可能である**（§2）。1Password Service Accounts と公式 JavaScript SDK（`@1password/sdk`）を用いることで、追加インフラなしに Vault 内アイテムのメタデータを取得できる。

### 目的

- 1Password を GitHub / AWS / Google Cloud / Cloudflare に続く自動スキャン対象インテグレーションとして追加する
- 1Password Vault 内のアイテムを `identity_locations`（Location タイプ: `Vault Item`）として自動棚卸しする
- **同期対象の指定は「1Password 側のタグによる発見 + seiton 側の承認」の二段構え**とする（§4）。1Password には NHI と無関係なアイテム（個人ログイン・社内 Wiki のパスワード等）が大量に存在するため全量同期は管理が破綻する。一方、日常の追加運用は 1Password 側のタグ付けで完結させ、台帳への反映（承認）だけを seiton 側で行うことで、運用の軽さと監査可能性を両立する

### 非目標

- アイテムのシークレット値の取得・保存（設計ルール「NHI の値は DB に保存しない」に従い、メタデータのみ扱う。採用する API もメタデータのみ返すものを使う）
- 1Password 側のアイテムの作成・更新・削除・タグ操作（読み取り専用連携）
- Events API によるアイテム利用状況（誰がいつ参照したか）の取得（将来検討、§13）
- Connect Server / SCIM ブリッジ連携

---

## 2. 1Password API の調査結果

### 2.1 連携方式

Service Accounts と公式 SDK を使う。Connect Server・1Password CLI と比べた理由は [ADR 007](../adr/007-1password-tag-discovery-with-approval.md) を参照。Events Reporting API は監査イベントの取得専用でアイテム一覧を取れないため対象外とし、将来のリスク評価の候補とする。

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
| `client.items.list(vaultId)` | `ItemOverview[]`: `id` / `title` / `category` / `vaultId` / **`tags`** / `websites` / `state`（Active / Archived）/ `createdAt` / `updatedAt` | **含まない** |
| `client.items.get(vaultId, itemId)` | `Item`（フィールド値を含む完全体） | 含む — **本連携では使用しない** |

- `items.list()` がメタデータのみを返すことは公式 SDK の型定義で確認済み。スキャナ・Web API とも `items.get()` は呼ばないため、シークレット値が seiton のプロセスに載ることはない
- `ItemOverview.tags` を含むため、**タグによる同期候補の発見は追加の API 呼び出しなしに実現できる**（SDK にタグでのサーバーサイドフィルタはないため、フィルタはアプリ側で行う）

### 2.4 レート制限

- 時間あたり（60 分窓・read / write 独立）と日次の上限があり、プラン（Individual / Teams / Business）で異なる
- Business の場合: **10,000 リクエスト/日/Service Account、50,000 リクエスト/日/アカウント**
- 本連携の消費量はスキャン 1 回あたり「`vaults.list()` 1 回 + 対象 Vault 数」回の read のみ（`items.list()` は Vault 単位で 1 回）。日次スキャンで Vault 100 個でも約 100 read/日であり、最小プランでも問題にならない
- 上限超過時はエラーが返り、窓のリセットまで待つ必要がある。スキャナはこれを通常のフェッチ失敗（§6.5）として扱う

### 2.5 実行環境

- SDK は Rust コア（WASM）を含む npm パッケージで、Node.js で動作する。Cloud Run Jobs（scanner）・Cloud Run（web、手動スキャン）双方で利用可能
- `1password.com` へのアウトバウンド HTTPS が必要

---

## 3. 概要

```
① 接続                        ② 1Password 側でタグ付け        ③ スキャン（発見）
POST /api/integrations        棚卸ししたいアイテムに           全 Vault を items.list し
  type: onepassword           同期タグ（既定: `seiton`）  →    タグ付きアイテムを
  Service Account Token       を付与                          「同期候補」として登録
  → credentials DB へ暗号化                                    （Location はまだ作らない）
  → 管理レコード自動生成                                              │
    （セルフインベントリ）                                            ▼
                              ⑤ 以後のスキャン               ④ seiton 側で承認
                              承認済みアイテムのみ      ←     候補一覧から承認/却下
                              identity_locations へ upsert     → 監査ログに記録
```

- **タグ = 発見のシグナル、承認 = 台帳への確定**。タグを付けただけでは同期されず、seiton 上で承認して初めて Location が作られる
- タグが外れても承認済みアイテムの Location は**自動では削除しない**（警告表示に留める）。台帳からの除外は必ず seiton 側の明示操作で行う（§4.4）
- スキャンは既存スキャナの共通フロー（upsert + `softDeleteMissingLocations`）に従う
- 発見したアイテムは Location のみ生成する。`identity_credentials` は生成しない（§6.4）

---

## 4. スコープ設計（選択的アイテム同期）

本連携の核心。既存インテグレーションのスコープ指定（GCP の organizationId/projectId、AWS の region 等）はいずれも「粗い単位で全量」だが、1Password では**タグによる発見 + seiton 側承認**を採用する。

### 4.1 二層のスコープ

| 層 | 誰が制御 | 単位 | 役割 |
|---|---|---|---|
| 1Password 側 | 1Password 管理者（トークン発行時） | Vault | Service Account がそもそも見える範囲を最小化する（最小権限）。Private Vault は構造的に対象外 |
| seiton 側 | seiton ユーザー（候補の承認） | **アイテム** | タグで発見された候補のうち、棚卸し対象として確定するものを承認する |

ドキュメント（ユーザー向け）では「スキャン専用の Service Account を作成し、NHI を保管している Vault のみに `read_items` 権限で絞る」ことを推奨手順とする。

### 4.2 指定方式

タグで候補を見つけ、seiton で承認したものだけを同期する。採用しなかった案と理由は [ADR 007](../adr/007-1password-tag-discovery-with-approval.md) を参照。

### 4.3 同期タグ

- タグ名は `integrations.config` の `onepasswordSyncTag` で組織ごとに設定可能。既定値は **`seiton`**
- タグの照合は完全一致（大文字小文字は区別しない。1Password のタグ運用の実態に合わせる）
- タグ名を変更すると、旧タグのみ付いたアイテムは以後「タグ付きで検出」されなくなる（候補・承認済みの扱いは §4.4 の「タグが外れた場合」と同じ）

### 4.4 状態遷移と挙動

`onepassword_sync_targets` の行は次の 3 状態を持つ（§5.4）:

```
（スキャンがタグ付きアイテムを検出）
        │ 自動登録
        ▼
    pending ──承認──▶ approved ──同期解除──▶ dismissed
        │                                        │
        └───────却下──────▶ dismissed ──再検討──┘（pending に戻す）
```

| 事象 | 挙動 |
|---|---|
| タグ付きアイテムを新規検出 | `pending`（同期候補）として登録。**Location は作らない**。UI に件数バッジで通知 |
| 候補を承認（`pending` → `approved`） | 保存と同時にスキャンを自動投入し、Location を upsert する（実行中のスキャンがある場合は次のスキャンで反映）。承認操作を監査ログに記録 |
| 候補を却下（`pending` → `dismissed`） | 以後タグが付いたままでも再提案しない（候補一覧の「却下済み」から復帰は可能） |
| 承認済みを同期解除（`approved` → `dismissed`） | 保存と同時にスキャンを自動投入し、**Location が削除済み（soft-delete）になる**。UI に警告を表示して確認を取る |
| 承認済みアイテムの**タグが外れた** | **Location は削除しない**。同期は継続し、UI に「タグが外れています」の警告を表示する。意図的な除外なら seiton 側で同期解除を行う（タグ外し＝事故の可能性を否定できないため、削除は必ず明示操作を経由させる） |
| 承認済みアイテムが 1Password 側で**削除・アーカイブされた** | 次回スキャンで Location が削除済みになる（`items.list()` は Active のみ返す。保管場所として実在しなくなったため、こちらは事実の反映として自動削除する）。行は残し UI に「未検出」と表示する |
| `pending` のままタグが外れた / アイテムが消えた | 候補一覧に「未検出」として残る。一定の目視整理はユーザーに委ね、行の削除操作を提供する |
| 行の削除（整理） | 「未検出」またはタグが外れた行のみ UI から削除できる。**同期タグが付いたままの行は削除不可**（行 = 却下の記憶のため、削除すると次回スキャンで候補として再検出され、却下の意図が静かに無効化される）。`approved` の行は先に同期解除が必要 |

**なぜ「タグ外れ」と「アイテム削除」で挙動を分けるか**: Location は「そこに NHI が保管されている」という事実の記録である。アイテムの削除は事実の消滅だが、タグの有無はアイテムの実在と無関係な「意図の表明」であり、タイプミスや誤操作で外れ得る。意図の変更は必ず seiton 側の監査可能な操作で確定させる。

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
| `onepasswordSyncTag` | string / 既定 `seiton` | 同期候補の発見に使うタグ名（§4.3）。上限 `.max(100)` |
| `onepasswordAccountUrl` | string / 省略可 | 1Password Web アプリの URL（例: `https://my.1password.com`）。Location の `config_url` 生成にのみ使用（§5.5）。未設定ならトークンのサインインアドレスを使う。上限 `.max(2048)` |

`PUBLIC_INTEGRATION_CONFIG_KEYS`（`packages/credentials-db/src/public-config.ts`）と `integrationConfigSchema`（`apps/web/src/lib/integration-schemas.ts`）の両方に上記 2 キーを追加する（両者の同期はテストで担保済みの既存機構に乗る）。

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
- 接続時（`POST /api/integrations`）と認証情報の更新時（`PUT /api/integrations/:id/credential`）は、保存する前にトークンで 1Password に接続できることを確かめる。失敗したら何も保存しない
  - 接続は `packages/onepassword` の `connectOnePassword()` に集約し、web と scanner で共用する。SDK は `createClient()` の中で認証の通信をするため、成功すればトークンは有効である。Vault は読まず、15 秒で打ち切る
  - 失敗は `OnePasswordConnectionError` の 3 種類に分け、日本語の文言を画面とスキャン履歴に出す。SDK の元のエラーは `cause` に残し、サーバーのログにだけ出す

    | code | 意味 | HTTP |
    |---|---|---|
    | `INVALID_TOKEN` | トークンが原因と言い切れるもの（再発行・取り消し・値の欠け） | 400 |
    | `RATE_LIMITED` | 回数制限 | 502 |
    | `UNAVAILABLE` | 通信の失敗・1Password の障害・判別できないもの | 502 |

  - SDK は通信の失敗にも `authentication error:` を付けるため、この接頭辞ではトークンの無効を判定しない
  - **トークン内の `signInAddress` が 1Password のドメイン（`*.1password.com` / `.ca` / `.eu`）でなければ、通信せずに `INVALID_TOKEN` とする**。SDK は接続先を検証しないため、細工したトークンで内部のアドレスに接続させられる（SSRF）

### 5.4 新テーブル `onepassword_sync_targets`

同期候補と承認状態を保存する専用テーブル。`integrations.config`（jsonb）への保存は、(a) 行が数百件になり得てサイズ規律がない、(b) 状態遷移の監査証跡を残せない、(c) strict allow-list の設計意図（接続設定のような少数の静的キー）に反する、ため不採用（§13 #3）。

```typescript
// packages/db/src/schema/onepassword-sync-targets.ts（ID は他テーブルと同様 varchar(36) + cuid2）
export const onepasswordSyncTargets = pgTable('onepassword_sync_targets', {
  id: varchar('id', { length: 36 }).primaryKey(),
  organizationId: varchar('organization_id', { length: 36 }).notNull().references(() => organizations.id),
  integrationId: varchar('integration_id', { length: 36 }).notNull()
    .references(() => integrations.id, { onDelete: 'cascade' }),
  vaultId: varchar('vault_id', { length: 36 }).notNull(),      // 1Password Vault UUID（26 文字）
  itemId: varchar('item_id', { length: 36 }).notNull(),        // 1Password Item UUID（26 文字）
  vaultName: varchar('vault_name', { length: 200 }).notNull(), // 表示用キャッシュ。スキャン時に更新
  itemTitle: varchar('item_title', { length: 200 }).notNull(), // 表示用キャッシュ。スキャン時に更新
  status: varchar('status', { length: 50 }).notNull().default('pending'),
    // 'pending' | 'approved' | 'dismissed'（§4.4）
  firstDetectedAt: timestamp('first_detected_at', { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),      // アイテムとして最後に検出された時刻（タグの有無を問わない）
  lastTaggedAt: timestamp('last_tagged_at', { withTimezone: true }),  // 同期タグ付きで最後に検出された時刻
  // Vault の取得に成功したのにアイテムが見つからなかった最初の時刻（「未検出」警告）。
  // 再検出でクリアする。Vault 取得の失敗時は「見えなかっただけ」なのでセットしない
  missingSince: timestamp('missing_since', { withTimezone: true }),
  approvedByUserId: varchar('approved_by_user_id', { length: 36 }).references(() => users.id),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  integrationItemUniq: uniqueIndex(...).on(table.integrationId, table.itemId),
  orgIntegrationStatusIdx: index(...).on(table.organizationId, table.integrationId, table.status),
}))
```

- `pending` 行の作成者はスキャナ（system）。承認・却下・同期解除はユーザー操作で、`approvedByUserId` / 監査ログに残す
- UI の警告は導出で判定する（`apps/web/src/lib/onepassword-sync-target-warnings.ts`）: `missingSince` がセットされていれば「未検出」、未検出でなく `lastTaggedAt < lastSeenAt`（または null）なら「タグが外れています」（`approved` のみ表示）。スキャナは 1 回のスキャンで単一の時刻を使うため、タグ付き検出時は両者が同時刻になり厳密比較で判定できる
- 1 インテグレーションあたりの行数上限は **2,000 件**（うち `approved` は 1,000 件まで。Zod でバリデーション）。スキャンで候補が上限を超える場合は超過分を登録せず `scan_logs` に警告を残す（暗黙の切り捨てにしない）
- CRUD は `packages/db/src/services/` にサービス関数を新設し、Route Handler から直接操作しない（既存方針に従う）。状態遷移・スキャンからの一括更新は `db.transaction()` で行う

### 5.5 `identity_locations` への書き込み（`approved` のみ）

| カラム | 値 |
|---|---|
| `integrationId` | 当該インテグレーション |
| `serviceId` / `typeId` | `resolveLocationType(orgId, 'onepassword_vault_item')` で解決 |
| `identifier` | `onepassword_vault_item:{vaultId}:{itemId}`（UUID ベースで安定。リネームに影響されない） |
| `path` | `{vaultName}/{itemTitle}`（表示用。スキャンごとに最新化） |
| `name` | `Vault Item: {vaultName} / {itemTitle}`。スキャンごとに最新化し、人が変えた名前は上書きしない（[ADR 044](../adr/044-generated-location-names.md)） |
| `configUrl` | `{アカウント URL}/vaults/{vaultId}/allitems/{itemId}`。アカウント URL は `onepasswordAccountUrl`、未設定ならトークンに含まれる `signInAddress` から求める（[トークンの形式](https://developer.1password.com/docs/service-accounts/security/)）。どちらからも分からなければ null |
| `rawMetadata` | `{ vaultId, itemId, category, tags, websites, itemCreatedAt, itemUpdatedAt, generatedName }`（`ItemOverview` の非秘密メタデータのみ） |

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
3. `connectOnePassword` で接続を確認（§5.3）
4. `autoActivateForIntegration(orgId, 'onepassword')`
5. `integrations` INSERT + `storeCredential`（AES-256-GCM）
6. `syncManagedInventoryForIntegration(...)` — §6.2

接続直後は候補が 0 件のため、完了画面で「1Password 側で対象アイテムに同期タグ（`seiton`）を付け、スキャン後に候補を承認してください」という導線を表示する（§8.1）。

### 6.2 管理レコード（セルフインベントリ）

Service Account Token は seiton が預かる秘密情報であるため、`spec-integration-credential-self-management.md` §3 の原則に従い管理レコード生成の対象とする。

| 項目 | 値 |
|---|---|
| Credential | service = `1Password` / keyType = `Service Account Token`（プリセット既存） |
| `identifier_hint` | **トークン値の SHA-256 フィンガープリント**（base64・44 文字）。トークン ID は値からオフラインで導出できないため Cloudflare と同方式 |
| `sensitivity_level` / `rotation_period_days` | `high` / `90`（既存の預かりキーと同一ポリシー） |
| `config_url` | `{onepasswordAccountUrl}/developer/infrastructure/serviceaccounts`（accountUrl 未設定なら null）。アカウント URL は PATCH（接続設定）でも変わるため、config 変更時に `updateManagedCredentialConfigUrl` で管理 Credential へ追随させる |
| Location | service = `seiton` / type = `Integration Credential Store`（既存） |

**§5.7（スキャナとの重複排除）の検討**: 本スキャナが列挙するのは「Vault 内アイテム」であり、1Password の Service Account 一覧は SDK から取得できない（列挙 API がない）。つまりスキャナが預かりトークン自身を再発見する経路が存在せず、Cloudflare で必要だった自己除外ロジックは**不要**。

### 6.3 スキャン（`jobs/scanner/src/onepassword.ts`）

`scanOnePasswordIntegration(integrationId, organizationId): Promise<ScanResult>`。既存スキャナの共通形に従う（`cloudflare.ts` をテンプレートとする）。fetch 層は `onepassword-fetch.ts` に分離し、SDK 呼び出しをモック可能にする。

```
1. integration ロード・type 検証
2. readOnePasswordCredential() → 無ければ throw
3. autoActivateForIntegration(orgId, 'onepassword', { actorType: 'system' })
4. resolveLocationType(orgId, 'onepassword_vault_item') → null なら warn してスキップ（throw しない）
5. onepassword_sync_targets を全件ロード
6. vaults.list() → Vault ごとに items.list(vaultId)（read は 1 + Vault 数）
   - タグ照合（onepasswordSyncTag、case-insensitive）は fetch 後にアプリ側で実施
7. db.transaction:
   【候補の発見・状態の更新】
   - タグ付きで検出 & 行なし → pending として INSERT（firstDetectedAt / lastTaggedAt / lastSeenAt）
   - 既存行のアイテムを検出 → lastSeenAt 更新。タグ付きなら lastTaggedAt も更新。
     vaultName / itemTitle キャッシュを最新化
   【Location の upsert（approved のみ）】
   - approved かつ検出されたアイテムを (integrationId, typeId, identifier) で upsert
     INSERT → created++ / UPDATE → { lastSeenAt, name（人が変えていなければ）, path, configUrl, rawMetadata, deletedAt: null }
     （typeId 解決の成否によらず、検出された approved の identifier は seenIdentifiers に積む）
   - softDeleteMissingLocations(tx, { integrationId, seenIdentifiers, excludeConditions })
8. credentialsCreated = 0（§6.4）
```

- **`approved` 以外の行から Location を作らない**。soft-delete の分母（`seenIdentifiers`）も approved の検出結果のみで構成する。`dismissed`（同期解除）済みの identifier は seenIdentifiers に入らないため、次回スキャンで自然に soft-delete される
- タグ照合はアプリ側フィルタのため、Vault 内の全アイテムのメタデータが一度メモリを通る。保存するのは候補行と approved の Location のみで、対象外アイテムのメタデータは永続化しない
- `jobs/scanner/src/index.ts` の dispatch に `onepassword` 分岐を追加し、`location-config-url.ts` に `ONEPASSWORD_VAULT_ITEM` の case を追加する

### 6.4 Location のみ生成し、Credential は生成しない

1Password のアイテムは「他サービスの NHI の**置き場**」であり、アイテム自体が発行元サービスのキーである。スキャナはどのサービスのどのキーかをメタデータから確実には判定できない（タイトルは自由記述）ため、**スキャンでは `identity_credentials` を生成せず Location のみ登録する**。Credential との紐付け（`nhi_links`）は既存のノート・エンリッチメントフローでユーザーが行う。

### 6.5 エラー処理（部分失敗と soft-delete の安全性）

`docs/specs/spec-jobs.md` §2.5 の三層ルールに従う:

| 失敗 | 扱い |
|---|---|
| `onepassword_sync_targets` のロード失敗 / `vaults.list()` 失敗 | throw（分母が定まらない） |
| ある Vault の `items.list()` 失敗（権限剥奪・レート超過・404 等） | `logScannerError` で warn し、`notLike('onepassword_vault_item:{vaultId}:%')`（`escapeLikePattern` 適用）を `excludeConditions` に積んで soft-delete から除外。その Vault の行は `lastSeenAt` / `lastTaggedAt` を更新しない（未検出扱いにもしない）。**全 Vault が失敗した場合のみ throw** |
| SDK クライアント初期化失敗（トークン失効等） | throw（scan_logs に failed + lastError。文言は §5.3） |

Vault 単位の失敗は「アクセスできなくなった」だけで「アイテムが消えた」ではないため、削除扱いにしない。トークン再発行で Vault が減った場合、その Vault は `items.list()` がエラーになり続けるが上記により Location は残る。意図的に対象から外す場合は seiton 側で同期解除する（→ 次回スキャンで削除済み化）。

### 6.6 レート制限方針

- スキャンの read 回数は `1 + Vault 数` であり、ページネーション・スロットリング機構は初期実装では不要（`items.list()` は全件返す）
- レート超過エラーは §6.5 の失敗として扱う。リトライはしない（次回スキャンに委ねる）
- 候補一覧・承認 UI は DB（`onepassword_sync_targets`）のみを読むため 1Password API を消費しない。候補の更新は既存の手動スキャン（`POST /api/integrations/:id/scan`）に相乗りし、live 呼び出し専用のエンドポイントは設けない

---

## 7. API への影響

| エンドポイント | 変更 | 説明 |
|---|---|---|
| `POST /api/integrations` | 拡張 | `type: 'onepassword'` を受け付ける（credential = Service Account Token、config = `onepasswordSyncTag` / `onepasswordAccountUrl?`） |
| `PATCH /api/integrations/:id` | 拡張 | `onepasswordSyncTag` / `onepasswordAccountUrl` の変更（既存の config 更新に乗る）。現在の config にマージしてから正規化するため、省略したキーは保持される（空文字の明示送信はクリア）。アカウント URL の変更は管理 Credential の `config_url` にも追随する |
| `PUT /api/integrations/:id/credential` | 拡張 | トークンのローテーション（Vault アクセス範囲の変更もこれで行う）。管理レコードの hint（フィンガープリント）も更新される |
| `GET /api/integrations/:id/onepassword/sync-targets` | **新設** | 候補・承認済み・却下済みの一覧。各行に導出済みの警告（タグ外れ・未検出）を付与して返す |
| `PATCH /api/integrations/:id/onepassword/sync-targets` | **新設** | 状態遷移の一括適用: `{ updates: [{ id, status }] }`。許可される遷移は §4.4 の図の通り（それ以外は 409）。トランザクションで適用し監査ログを記録。Location に影響する変更（承認・承認済みの同期解除）を含む場合はスキャンを自動投入し、レスポンスの `scanQueued` で投入結果を返す（実行中で投入見送り・投入失敗は false。変更の保存自体は成功として返す） |
| `DELETE /api/integrations/:id/onepassword/sync-targets/:targetId` | **新設** | 未検出行の整理用。`approved` の行は直接削除不可（先に同期解除を要求、409） |
| `POST /api/integrations/:id/scan` | 変更なし | 既存の dispatch が `onepassword` に対応するのみ。候補の発見もスキャンの一部として実行される |

- sync-targets 系はすべて DB のみを参照・更新し、1Password への live 呼び出しは行わない（トークンがブラウザに渡ることも、Web リクエスト起因でレートを消費することもない）

---

## 8. UI 設計

### 8.1 接続フォーム（`credential-forms.tsx` に `OnePasswordCredentialForm` を追加）

| 項目 | 必須 | 説明 |
|---|---|---|
| Service Account トークン | ✅ | `type="password"`。形式エラーは `@seiton/shared` のメッセージをそのまま表示 |
| 同期タグ | - | 既定値 `seiton` をプレースホルダで案内。変更可能 |
| アカウント URL | - | 例: `https://my.1password.com`。Location へのリンク生成に使用 |

- 冒頭に `<DocsLink slug="integrations/1password" />` を設置
- `create-integration-dialog.tsx`（`defaultDisplayNames` / type union / 分岐）、`available-integrations-section.tsx`（一覧 + アイコン）、`integration-summary.ts` / `integration-info.ts`（一覧の行の要約: 同期タグ・**候補件数**）、`[id]/components/integration-header.tsx`（詳細ヘッダーの **同期対象を管理** ボタンと候補件数バッジ）への追加も併せて行う
- 接続完了後、「1Password 側で対象アイテムに同期タグを付け、スキャン後に候補を承認してください」の案内を表示する

### 8.2 同期対象管理ダイアログ（新規: `onepassword-sync-targets-dialog.tsx`）

`aws-config-dialog.tsx`（接続後に設定を編集する前例）に倣い、インテグレーション詳細ページのヘッダーの **同期対象を管理する** から開く。タブまたはセクションで 3 状態を表示:

- **同期候補（pending）**: タグ付きで発見されたアイテム。Vault 名・タイトル・カテゴリ・タグ・検出日時を表示し、複数選択して「承認する」「却下する」を選べる。検索ボックスで絞り込み可能
- **同期中（approved）**: 承認済み一覧。「タグが外れています」「未検出」の警告バッジを表示。「同期を解除する」操作には確認ダイアログ + 警告文言: **「同期を解除したアイテムの Location は次回のスキャンで削除済みになります」**（AWS の文言に倣う）
- **却下済み（dismissed）**: 候補に戻す（pending）と行削除が可能

同期タグ・アカウント URL の編集も本ダイアログに含める（`PATCH /api/integrations/:id`）。タグ変更時は「変更後は新しいタグの付いたアイテムのみが候補として検出されます」と注記する。

### 8.3 Storybook

新規クライアントコンポーネント（フォーム・ダイアログ）は CSF3 + `tags: ['autodocs']` でストーリーを追加する（title: `Dashboard/Integrations/...`）。候補あり・警告あり・空状態のストーリーを用意する。

---

## 9. 権限（RBAC）・監査ログ

- 接続・切断・認証情報更新・候補の承認/却下/同期解除の権限は既存インテグレーション操作と同一とする
- `AUDIT_ACTIONS` に追加:

```typescript
'integration.onepassword.sync_target.approve'   // 候補の承認（対象アイテム・件数を metadata に記録）
'integration.onepassword.sync_target.dismiss'   // 候補の却下 / 承認済みの同期解除
'integration.onepassword.sync_target.restore'   // 却下済みの再検討（pending へ復帰）
'integration.onepassword.sync_target.delete'    // 未検出行の削除
```

接続・切断・ローテーション・config 変更（同期タグ等）は既存の汎用アクションに乗る。監査記録はサービス層で行う（既存方針）。

---

## 10. 要対応の検知との関係

- 検知時のイベントは発行しない。要対応は Inbox のタスクとして導出する（[ADR 014](../adr/014-retire-risk-engine.md)）
- 預かった Service Account Token の管理レコード（§6.2）は、他の預かりキーと同様にローテーション期限等の評価対象となる
- 将来: 同期候補の通知（「未承認の候補が N 件あります」）を Inbox / Slack 通知に統合することを検討する（現時点では一覧の行の「同期候補 n 件」と詳細ヘッダーのバッジ表示のみ）
- 将来: Events Reporting API を使えば「同期対象アイテムが最近参照されているか」を取得でき、未使用 NHI の検出に活用できる（別トークン・別レート制限。§13）

---

## 11. ユーザー向けドキュメント

実装 PR に以下を含める（`docs/specs/spec-user-docs.md` に従う）:

- `apps/web/content/docs/integrations/1password.md` を新設（`cloudflare.md` の構成を踏襲）
  1. Service Account の作成手順 — スキャン専用アカウントとし、**NHI を保管する Vault のみに読み取り権限**を付与することを推奨
  2. seiton への接続（UI ラベルを一字一句転記）
  3. 同期の仕組み — タグ付け → スキャンで候補検出 → seiton で承認、の流れ。タグを付けただけでは同期されないこと、タグが外れても自動削除されないこと、1Password 側でのアイテム削除・アーカイブは削除済みとして反映されること
  4. スキャン結果の見え方・トラブルシューティング（トークン失効・レート超過・Vault アクセス剥奪のエラー文言、候補が検出されないときの確認手順 = タグ名・Vault 権限）
- `disconnect.md` に「1Password の場合」を追記（切断時は候補・承認状態も削除される: `onDelete: 'cascade'`）
- CLAUDE.md のコード↔ドキュメント対応表に行を追加（`credential-forms.tsx`（1Password フォーム）/ `onepassword-sync-targets-dialog.tsx` / `jobs/scanner/src/onepassword*.ts` → `integrations/1password.md`）
- UI ラベルの用語を `prh.yml` に登録（「Service Account トークン」「同期タグ」「同期候補」等）

---

## 12. テスト方針

| 種別 | 対象 |
|---|---|
| 単体（shared） | `onepassword-service-account-token.ts`: 正常形式・プレフィックス不正・長さ超過・フィンガープリント安定性 |
| 単体（onepassword） | `connectOnePassword`: 接続先のドメインの検証、SDK のエラーの分類、タイムアウト |
| 単体（scanner） | `onepassword.ts`: fetch 層（SDK）を `vi.mock` + `vi.hoisted` でモックし、①タグ照合（大文字小文字）②候補の新規登録 ③approved のみ Location upsert ④タグ外れで Location が消えないこと ⑤アイテム消失で soft-delete されること ⑥dismissed の identifier が seenIdentifiers に入らないこと ⑦Vault 単位失敗時の `excludeConditions` と lastSeenAt 非更新 ⑧全 Vault 失敗時 throw ⑨候補上限超過時の警告、を検証 |
| 単体（db services） | 状態遷移の許可判定（不正遷移の拒否）・一括更新トランザクション・上限バリデーション |
| E2E（apps/web） | 切断、接続できないトークンの拒否（理由の表示 + 保存されないことの確認）、同期対象管理ダイアログの空状態表示と接続設定（同期タグ）の変更。1Password への外部呼び出しは発生させない（接続済みの状態は DB へ直接投入し、拒否の確認には通信前に弾かれるトークンを使う。sync-targets API は DB のみ参照）。有効なトークンでの接続は、web の API の単体テストで SDK をモックして確かめる。候補行はスキャナだけが生成するため、DB へ直接投入し、承認・却下・候補に戻す・同期解除・行の削除を画面から操作して、一覧と案内が変わることを確かめる（`onepassword-sync-targets.spec.ts`）。Location への反映はスキャンを要するため、サービス層と scanner の統合テストで担保する |

---

## 13. 決定事項

| # | 論点 | 決定 | 理由 |
|---|---|---|---|
| 1 | 連携方式 | Service Accounts + 公式 JS SDK | 追加インフラ不要・トークン 1 つで完結。Connect Server は顧客側運用が必要で SaaS のセットアップ体験に不適。CLI はバイナリ同梱が必要で SDK に対する優位性なし |
| 2 | 同期対象の指定方式 | **タグによる発見 + seiton 側の承認**（対話レビューで決定） | 日常の追加は 1Password 側のタグ付けで完結して運用が軽く、台帳への反映は必ず seiton の承認 = 監査ログを通る。タグのみの自動同期は変更が暗黙に起き追跡不能、UI ピッカーのみは動線が重く登録漏れに気づけない（§4.2） |
| 3 | 候補・承認状態の保存先 | 専用テーブル `onepassword_sync_targets` | `integrations.config` は少数の静的キー前提の strict allow-list であり、数百件規模・状態遷移・監査が必要なデータには不適 |
| 4 | タグ付きアイテムの自動同期 | しない（承認まで Location を作らない） | オプトイン確定を seiton 側に置くことが本方式の目的。タグ操作ミスが台帳に直接影響しない |
| 5 | 承認済みアイテムのタグが外れた場合 | Location は削除せず警告表示。除外は seiton 側の明示操作のみ | タグはアイテムの実在と無関係な「意図の表明」であり事故で外れ得る。意図の変更は監査可能な操作で確定させる |
| 6 | 1Password 側でのアイテム削除・アーカイブ | 次回スキャンで soft-delete | 保管場所としての実在が消えた事実の反映。既存の `softDeleteMissingLocations` の意味論そのまま |
| 7 | 同期解除（approved → dismissed） | 次回スキャンで soft-delete。UI で事前警告 | AWS リージョン変更と同挙動。明示操作なので警告 + 確認で足りる |
| 8 | スキャンでの Credential 生成 | しない（Location のみ） | アイテムがどのサービスのキーかをメタデータから確実に判定できない。誤登録の恒久化を避け、紐付けはユーザーのエンリッチメントに委ねる |
| 9 | 預かりトークンの `identifier_hint` | SHA-256 フィンガープリント（44 文字） | トークン ID をオフライン導出できない（Cloudflare と同方式）。スキャナが Service Account を列挙する経路がないため自己除外ロジックは不要 |
| 10 | シークレット値の取り扱い | `items.get()` を一切呼ばない | `items.list()` はメタデータのみ返す（tags を含む）。値がプロセスに載る経路を作らない |
| 11 | `config_url` | アカウント URL の任意入力から生成し、未入力ならトークンの `signInAddress` で補う | SDK にはアカウント URL を取得する手段がないため。トークンからも読み取れなければ null（既存の `buildLocationConfigUrl` は null 許容） |
| 12 | Vault アクセス範囲の変更 | トークン再発行（既存ローテーション API） | Service Account の権限は発行後変更できないという 1Password 側の仕様 |
| 13 | 候補発見の live API | 設けない（スキャンに相乗り） | 候補・承認 UI は DB のみ参照とし、Web リクエスト起因のレート消費とエンドポイントの重複を避ける。手動スキャンは既存エンドポイントで可能 |
| 14 | Events API 連携 | 将来検討 | アイテム利用状況は未使用 NHI 検出に有用だが、別トークン・別スコープの独立した機能であり本仕様の範囲外 |
| 15 | 接続時の確認 | 保存前に 1Password へ接続して確かめる（当初の「形式チェックのみ」から変更） | 無効なトークンが、スキャンの失敗まで気づかれなかった。通信できないときも保存しない |

### 未解決論点（実装前に確認）

- レート制限の時間あたり上限の正確な数値はプラン別に公式ドキュメント（developer.1password.com/docs/service-accounts/rate-limits/）で最終確認する（本文 §2.4 の日次上限は Business プランの公表値）
- `@1password/sdk` のバージョン固定方針と、SDK が要求する Node.js 最小バージョンの CI イメージとの整合
- 行数上限（候補 2,000 / 承認済み 1,000）の妥当性（初期ユーザーの Vault 規模を見て調整）
- 候補検出の通知手段（現状は一覧の行と詳細ヘッダーのバッジのみ。Inbox / Slack 通知は基盤整備後に §10 の方針で検討）
