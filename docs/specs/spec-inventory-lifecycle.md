# 仕様書: Credential / Location のライフサイクル・ステータス管理

> ステータス: Phase A〜C・C-2（存在の同期）・D（Anthropic インテグレーション）実装済み（マイグレーション: 0026 / 0027 / 0028 / 0029）。D-2（Usage API による最終使用日時）は未着手
> 最終更新: 2026-09-02

## 1. 背景と目的

### 現状の課題

1. **status 列の「取り合い」** — `identity_credentials.status` に「発行元での事実（失効した）」と「人間の意思（廃止すると決めた）」が同居し得る。発行元がキーの状態を返すインテグレーション（Anthropic Admin API 等）を導入すると、スキャナと人間が同じ列を上書きし合い、人間の判断が次のスキャンで黙って消える。
2. **「revoke したことにする」事故** — 実態の失効がまだなのに seiton 上で revoked にでき、その後の Console 作業を忘れると「台帳では死んでいるが実際は生きている鍵」が残る。棚卸しツールとして最も避けたい状態。
3. **hard delete による履歴喪失** — インテグレーション切断時に `identity_locations` と `integrations` 行を物理削除しており、過去の接続・設置記録が追えない。トラブルシュートにも誤操作にも弱い。
4. **状態遷移の爆発** — 上記を状態機械（`waiting_for_revoke` / `waiting_for_deactivate` 等の中間状態）で解こうとすると遷移が十数本になり、スキャナと人間のレース条件を遷移ごとに考慮する必要が生じる（§12 の却下案）。

### 目的

- 保存する状態を **`active` / `archived` の 2 値**に絞り、「要対応」の判断はすべて**事実列からの導出**にする
- 列単位で書き手を 1 人に固定し（スキャナ専用列 / 人間専用列）、取り合いを構造的に排除する
- **「発行元で死んだことが確認できるまで、台帳から消せない」** という不変条件で「revoke したことにする」事故を防ぐ
- hard delete を明示的なエスケープハッチに限定し、基本操作をアーカイブ（soft delete・復元可能）に統一する

## 2. 設計原則

1. **事実・意思・注意喚起を分ける。** 保存するのは「事実」（発行元がどう言っているか。スキャナが書く）と「意思」（人間がどうすると決めたか。人間が書く）のみ。「注意喚起」（要対応）は両者の食い違いから毎回導出し、保存しない。
2. **列単位のオーナーシップ。** 1 つの列に書き手は 1 人。スキャナ専用列に人間の書き込み口を作らない（ロジックでのガードではなく、API/UI が存在しないことで保証する）。
3. **導出は既存パターンに従う。** `task-queries.ts` の `rotation_due`（状態を保存せず条件式で導出）、`shouldUpdateLastUsedAt`（取得失敗時に既存値を消さない・巻き戻さない）と同じ流儀で実装する。
4. **不確実な情報で状態を変えない。** 「取れなかった」と「無かった」を常に区別する。API 呼び出しの失敗・一覧からの消失（理由不明）は事実列に記録するだけで、`status` には触れない。

## 3. ステータスモデル

### 3.1 保存する状態（Location / Credential 共通）

```mermaid
stateDiagram
  [*] --> active: 手動作成 / スキャナによる自動検知
  active --> archived: 手動アーカイブ（ガードあり・§7）
  active --> archived: インテグレーション切断（データ削除なし＝一括アーカイブではなく維持。§8 参照）
  archived --> active: 手動で復元（衝突検知・§9）
  active --> archived: スキャナが消失を確定検知（Location のみ）
  archived --> active: スキャナが再検出（Location のみ）
```

- UI 上の表現は「アーカイブ」。`notes` の `active` / `archived` と語彙を揃える。
- hard delete は「インテグレーション切断（関連データも削除）」のみに残す明示的なエスケープハッチ（§8）。
- Location のみスキャナが archive / 復元を行う。Location は「そこに在るか」自体が追跡対象であり、スキャン成功時の不在は確定情報だから（部分失敗は既存の `excludeConditions` で除外済み）。Credential はスキャナが archive しない（§6.3）。
- 設置先の API が無効だと確認できた場合も、スキャナが Location を archive する。中身が残っている可能性があるため、`archived_reason` で通常の消失と区別する（[ADR 016](../adr/016-archive-locations-of-disabled-api.md)。今は Google Cloud の Secret Manager のみ）

### 3.2 追加・変更する列

**`identity_credentials`**（すべて nullable・追加のみ）

| 列 | 型 | 書き手 | 内容 |
|---|---|---|---|
| `source_integration_id` | varchar(36) FK→integrations | スキャナのみ | この行の発行元を同期しているインテグレーション（= 検出元）。スキャナが作成・再検出した行に付く。null = 手動管理 |
| `issuer_status` | varchar(50) | スキャナのみ | 発行元が返した状態そのまま（例: Anthropic の `active` / `inactive` / `expired` / `archived`）。マッピングで潰さない |
| `issuer_credential_id` | varchar(100) | スキャナのみ | 発行元でのキー ID（例: `apikey_01...`）。突合キー |
| `issuer_scope` | varchar(100) | スキャナのみ | 発行元の一覧を取得する単位（Google Cloud のプロジェクト ID など）。一部の単位の取得に失敗したとき、残りの消失を判定するために使う（§6.1）。単位を分けない連携では null |
| `issuer_expires_at` | timestamptz | スキャナのみ | 発行元が決めた有効期限。Google Cloud のサービスアカウントキーと Cloudflare の Account API Token で記録する。期限なしは null |
| `issuer_missing_since` | timestamptz | スキャナのみ | 正常なスキャンで一覧から消えていた最初の時刻。再検出でクリア。`issuer_status` は消さず最後の既知値を保持する |
| `issuer_synced_at` | timestamptz | スキャナのみ | 発行元の情報を最後に正常取得できた時刻 |
| `planned_action` | varchar(50) | 人間のみ | 廃止予定の宣言。当面は `revoke` のみ |
| `replaces_credential_id` | varchar(36) FK→identity_credentials | 人間のみ | 入れ替え元（前に使っていたキー）。§13 を参照 |

`status` は `'active' | 'archived'` に変更（`revoked` は `archived` へ移行、デッド値 `inactive` は廃止。§10）。

**`identity_locations`**

- `deleted_at` → `archived_at` にリネーム（意味は soft delete のまま。部分インデックス・`idx_identity_locations_deleted` も追随）
- 当初は新列なし（`last_seen_at` が既にあるため）。2026-12 に `archived_reason`（スキャナのみが書く）を追加した

**`integrations`**

- スキーマ変更なし。切断（データ削除なし）を行削除から `status = 'disconnected'`（既存の `IntegrationStatus`）への更新に変更（§8）

### 3.3 列のオーナーシップまとめ

| 列 | 人間 | スキャナ |
|---|---|---|
| `status`（台帳ライフサイクル） | ✅（ガードあり） | Location のみ ✅ |
| `issuer_*` 各列 | ❌（UI/API に書き込み口なし） | ✅ |
| `planned_action` | ✅ | ❌（ただし読み取りは可） |
| `replaces_credential_id` | ✅ | ❌ |
| `purpose` / `sensitivityLevel` 等の enrichment 項目 | ✅ | 作成時の初期値のみ（既存方針を維持） |
| `last_used_at` | ❌ | ✅（`shouldUpdateLastUsedAt` で前進のみ） |

## 4. 表示ステータスの導出

一覧・詳細に出すステータスは保存値ではなく、次の優先順で導出する（サービス層に導出関数を置く）。

```
1. status = archived                       → 「アーカイブ済み」
2. issuer_status が失効系（active 以外）      → 「失効済み（発行元）」
3. issuer_missing_since が非 null           → 「発行元で未確認」
4. planned_action = revoke                 → 「廃止予定」
5. それ以外                                 → 「稼働中」
```

複数該当し得るため（例: 廃止予定 かつ 発行元で失効）、主表示は上位 1 つ、残りはバッジで併記する。

## 5. 要対応（アテンション）の導出一覧

以下はすべて保存しない導出条件。`packages/db/src/services/task-service.ts`（以前の `task-queries.ts`）の既存パターン（`rotation_due` / `note_unattached`）に条件を追加する形で実装する。

| # | 対象 | 条件 | 意味・促すアクション |
|---|---|---|---|
| 1 | Credential | `status=active` AND `planned_action=revoke` AND 発行元に存在（`issuer_status` が失効系でなく `issuer_missing_since` が null） | 廃止予定。発行元での失効作業を督促。発行元で失効（#2）または消失（#3）が確認されると引き継がれ、アーカイブで完了 |
| 2 | Credential | `status=active` AND `issuer_status` が失効系 | 発行元で死んでいる。設置先（active な Location）が残っていれば掃除 → アーカイブを促す |
| 3 | Credential | `status=active` AND `issuer_missing_since` 非 null | 発行元の一覧から消えた（理由不明）。権限変更・削除の可能性を確認し、削除済みならアーカイブ |
| 4 | Credential | `status=active` AND リンクする Location が 1 件以上あり、かつ全て非 active | 設置先が全滅した鍵。まだ生きているなら失効を検討。設置先に `archived_reason = 'api_disabled'` があれば、中のシークレットの掃除も案内する |
| 5 | Location | `status=active` AND リンクする Credential が 1 件以上あり、かつ全て（archived または発行元に存在しない） | 失効済みの鍵が置きっぱなしの場所。掃除を促す |
| 6 | Location / Credential | 由来のインテグレーションが `disconnected` | 同期が止まっている。再接続かアーカイブを判断 |
| 7 | Credential | `status=archived` AND 由来のインテグレーションが接続中 AND 発行元に存在（#1 と同条件） | アーカイブ後も発行元にキーが残っている。§7 のガードにより通常は起きないが、切断中のアーカイブ→再接続や過去データで発生する。発行元で失効・削除するか、使うなら復元を促す |

- 「ローテーション」と「期限が近い」には、新しいキーに入れ替え済みの Credential を含めない（失効させるだけなので、更新を促さない）。「期限切れ」には含める。
- #1 の督促タスクは、発行元で失効または消失が確認された時点で条件が自動的に偽になる（クリア処理は不要）。
- #4 は「一度も設置先が登録されていない」ものを含まない（リンク 1 件以上が条件）。Anthropic のように設計上 Location を作らない連携の Credential が誤検知されないため。
- `nhi_links` はいかなる操作でも削除しない（従来の `revokeCredential` によるリンク削除は廃止。#4 / #5 の導出に必要）。

## 6. 発行元ステータス同期

### 6.1 方針: 連携を 2 クラスに分ける（どちらも「存在」は同期する）

スキャナが発行元の一覧からキーを列挙している以上、**キーが存在するという事実は同期できている**。状態 API の有無に関わらず、自動検出した Credential には検出元を `source_integration_id` として付け、存在の同期を行う。

| クラス | 例 | スキャナの挙動 |
|---|---|---|
| **状態が取れる**（一覧 API がキーの状態を返す） | Anthropic Admin API・OpenAI の Project API Key・Devin API（service user の API キー）・AWS IAM Access Key・GCP Service Account Key | 存在の同期に加え、`issuer_status` を毎スキャンで同期する。`issuer_credential_id` も同期するが、AWS と GCP はキー ID を `identifier_hint` に持つため使わない |
| **存在が取れる**（一覧 API はあるが状態は返さない） | GitHub Deploy Key・GCP API Key・Cloudflare Account API Token・OpenAI の Admin API Key | 存在の同期のみ（`source_integration_id` / `issuer_synced_at` / `issuer_missing_since`）。`issuer_status` には触れない（null のまま） |

**存在の同期**（全スキャナ共通ヘルパー `syncCredentialPresence`）:

- 一覧に居た Credential: `source_integration_id` を付与（未設定、または同期元が切断済みの場合。切断→再接続では新しいインテグレーション行が引き取る。接続中の他インテグレーションが同期している行とセルフインベントリの管理行は奪わない）、`issuer_synced_at` を更新、`issuer_missing_since` をクリア。`status` には触れない（archived の行も同期する）
- 一覧に居なかった Credential（`source_integration_id` が当該インテグレーションの行のうち、今回見えなかったもの）: `issuer_missing_since` を初回のみセット
- 当該種別の取得が部分的にでも失敗したスキャンでは「居なかった」判定を行わない（§6.2。見えなかっただけの可能性があるため）。「居た」側の更新は常に行う。Google Cloud のように一覧をプロジェクト単位で取得する連携では、`issuer_scope` に単位を記録し、失敗したプロジェクトの Credential だけを判定から外す（1 つのプロジェクトの API が無効なだけで、組織全体の消失検知が止まるのを防ぐ）。`issuer_scope` が未記録の行は、失敗したプロジェクトのものかもしれないため、失敗が 1 つでもあれば判定しない

スキャナが Credential の `status` を書き換えない方針（AWS スキャナの「削除判断はユーザーが行う」）は維持する。変わるのは「発行元で消えた事実を記録する」ことと、§7 のガードがその事実を使うことだけである。

### 6.2 取得失敗時のガード

- 発行元 API の呼び出しに失敗した場合、`issuer_*` のどの列も**書き換えない**（`shouldUpdateLastUsedAt` と同じ思想）。
- 正常なスキャンで一覧に居なかった場合のみ `issuer_missing_since` をセットする（未セット時のみ。既にセット済みなら維持）。再検出したらクリアする。
- 「一覧から消えた」を失効と同一視しない。`issuer_status` は最後の既知値を保持し、表示は「発行元で未確認」とする。

### 6.3 失効を検知しても自動アーカイブしない

発行元で失効した鍵がまだどこかに設置されている状態は、**掃除が必要な要対応アイテムそのもの**であり、自動アーカイブすると一覧から隠れてしまう。よってスキャナは事実（`issuer_status`）を記録するだけに留め、表示を「失効済み（発行元）」に変え、アーカイブは掃除完了後の人間の操作とする。

## 7. 人間操作のガード

| 操作 | 条件 | 挙動 |
|---|---|---|
| Credential のアーカイブ | `source_integration_id` 非 null かつ 由来のインテグレーションが接続中 かつ 発行元に存在（`issuer_status` が失効系でなく、`issuer_missing_since` が null） | **拒否**。「発行元にまだ存在します。先に発行元で失効・削除し、次回スキャンで消えたことを確認してください」＋ `config_url` への導線を出す。発行元で失効（状態が取れるクラス）または消失（存在が取れるクラス）が確認されて初めてアーカイブできる（＝「revoke したことにする」事故の防止）。判定は `isArchiveBlockedByIssuer`（`@seiton/shared`）に集約し、サービス層と UI で共用する |
| Credential のアーカイブ | 手動管理（`source_integration_id` null）、または由来のインテグレーションが `disconnected` | 許可（実態を検証できないため人間の判断に委ねる。切断済みは #6 のタスクで判断を促す） |
| Location のアーカイブ | スキャナ由来（`integration_id` 非 null）かつインテグレーション接続中 | **拒否**。スキャナが所有しており、archive しても次スキャンで復活するため（存在する事実が勝つ） |
| `planned_action` の設定・解除 | 常時 | 許可（台帳上の予約であり実態と矛盾しないため、自動同期の行にも設定できる） |
| セルフインベントリ管理行（`managed_integration_id` 非 null） | 既存仕様のまま | `assertNotManagedByIntegration` によるロック継続（本仕様の外側） |

## 8. インテグレーション切断時の挙動

切断ダイアログの 2 択の意味を再定義する。

| 選択 | integrations 行 | Location / Credential | 用途 |
|---|---|---|---|
| **切断（データ保持）** | `status='disconnected'` に更新（行は残す。接続履歴として参照可能。接続用認証情報は credentials DB から従来どおり削除） | `status` は変更しない。要対応 #6（切断済み連携由来）として表示 | 一時的な切断・付け替え |
| **切断（関連データも削除）** | 行を hard delete | スキャン検出分を hard delete（Location にリンクされた Credential に加え、`source_integration_id` で同期していた Location を持たない Credential も対象。従来どおりの除外条件: 手動登録・他インテグレーション管理・他 Location にもリンクされた Credential は消さず、`source_integration_id` だけを外して手動管理に戻す） | サービス解約・作り直し |

認証情報は credentials DB にあり、切断と 1 つのトランザクションにはできない。切断を確定する直前に削除し、失敗したら切断も取り消す。切断した後に削除だけが失敗すると、接続が画面から消え、鍵を消す手段がなくなるため。

切断は、接続を対象とする監査ログ（`integration.disconnect`）に、実行者・接続の種別・名前・設定と、関連データを削除したか（削除した件数）を残す。行を削除しても、誰がどの接続を切断したかを `/integrations/history` で追える。接続の作成は `integration.create`、認証情報を保存できずに取り消した作成は `integration.create_cancel` として残す。

**再接続時の引き取り（Phase C の検討事項）**: 切断（データ保持）後に同種のインテグレーションを再接続すると、スキャナは新しい `integration_id` で Location を再作成し、旧行が孤児として残る。スキャン時の突合で「同一 org・同一タイプ・同一 identifier の Location が切断済みインテグレーション配下にあれば `integration_id` を付け替えて引き取る」挙動を Phase C で検討する。

## 9. アーカイブからの復元と衝突検知

- 復元（`archived → active`）時に、同一の一意キー（スキャナ由来: `integration_id + type_id + identifier` / 手動: `organization_id + service_id + identifier`）の active 行が存在する場合は 409 で拒否し、既存行への導線を示す。
- 現行の手動 Location 用部分一意インデックスは「soft-delete 済みは UI に出ない」前提で `deleted_at IS NULL` を条件にしている。アーカイブを UI に出す本仕様ではこの前提が変わるため、衝突検知はサービス層で行い、インデックス条件は `archived_at IS NULL` に読み替えて維持する。
- スキャナの再検出はこの対象外（既存行の revive であり新規行を作らないため衝突しない）。

## 10. マイグレーション方針

1. `identity_credentials.status`: `revoked` → `archived` に UPDATE。`CredentialStatus` 型は `'active' | 'archived'` へ（`inactive` はコード上のデッド値のため廃止）
2. `identity_credentials` に §3.2 の 6 列を追加（全て nullable、既存行は null のまま = 手動管理扱い）
3. `identity_locations.deleted_at` → `archived_at` リネーム。関連インデックス 2 件（`idx_identity_locations_deleted`・手動用部分一意インデックス）を作り直し
4. 既存スキャナ由来 Credential（AWS Access Key・GitHub Deploy Key）の `source_integration_id` は遡及埋めしない（どの接続由来か確定できないため）。次回スキャン以降の突合で埋める
5. マイグレーションは手書きで追加し、journal の `when` は実タイムスタンプを使う（CLAUDE.md の既存ルール）

## 11. 段階的実装計画

各フェーズを独立した PR とし、マージ後に main からブランチを切り直す。すべての PR で: 手書きマイグレーション + `pnpm db:erd` / 単体テスト / `pnpm lint` `typecheck` `test` / web 変更時は E2E / UI 文言変更時はユーザードキュメント追随（CLAUDE.md の対応表参照）。

### Phase A: Credential 状態モデルの土台（§3.2 credential 分・§4・§7 ガード・§10-1,2）

- マイグレーション（status 移行 + 6 列追加）、`CredentialStatus` 型変更
- `revokeCredential` → `archiveCredential` に改名し、**`nhi_links` の削除を廃止**、§7 のガードを追加
- `syncCredentialStatusFromIssuer()` をサービス層に新設（`issuer_*` 列のみ更新。§6.2 のガード込み）
- 読み取り側の status 条件を統一（`/api/inventory/credentials` の `ne(status,'revoked')` 等を `archived` 基準に修正）
- 表示ステータス導出関数 + 一覧/詳細 UI の表示変更（「Revoke」→「アーカイブ」文言含む）

### Phase B: 導出タスク・要対応バッジ（§5）

- `task-queries.ts` に #1〜#5 の導出条件を追加（#6 は Phase C 後）
- `planned_action` の設定/解除 API・UI（サービス層経由 + 監査ログ）
- ダッシュボード/一覧への要対応バッジ表示

### Phase C: Location アーカイブ化・切断の再設計（§3.2 location 分・§8・§9・§10-3）

- `deleted_at` → `archived_at` リネームとスキャナ・UI の追随
- 切断（データ保持）を integrations の soft delete に変更。`listScanTargets` 等の一覧・スキャン対象から `disconnected` を除外
- 復元 UI + 衝突検知
- 要対応 #6 の導出を追加
- 既知バグの同時修正: GitHub スキャナの `excludeConditions` 未使用・AWS スキャナの `softDeleteMissingLocations` 未使用（部分失敗時の誤アーカイブ防止を全スキャナで統一）
- 再接続時の引き取り（§8）の設計判断
- ユーザードキュメント `integrations/disconnect.md` の更新必須

### Phase D: Anthropic インテグレーション（§6.1 の「状態が取れる」クラス第 1 号）

- サービスプリセット `Claude` に `integrationType: 'anthropic'` を追加（key type `API Key` / `Admin API Key` は定義済み）
- credentials-db に Admin API Key の payload 型・store/reader。接続時は既存のセルフインベントリ（`spec-integration-credential-self-management.md`）で Admin API Key 自体を管理 Credential として登録
- `jobs/scanner/src/anthropic-fetch.ts`: `GET /v1/organizations/api_keys` のページング取得（`after_id` カーソル）
- `jobs/scanner/src/anthropic.ts`: `issuer_credential_id`（= Anthropic の `id`）で突合し、作成 + `issuer_*` 同期（存在の同期は C-2 の `syncCredentialPresence` を使い、`issuer_status` の同期は同ヘルパーの `issuerStatusById` 拡張で行い、発行元の状態の書き込み経路を 2 本にしない。`issuer_credential_id` は突合キーであり、作成・手動行の引き取り時にスキャナが書く）。マッピング: `partial_key_hint`→`identifier_hint`、`name`→`purpose`（`Claude API Key: <name>`。作成時のみ）、`status`→`issuer_status`、Console URL→`config_url`、ワークスペース名→`permissions.details`。同じ部分ヒントで手動登録済みの行（発行元 ID 未設定）は引き取る。Location は作成しない（設置先は不明のため）
- web UI: `IntegrationType` union・接続/認証情報ダイアログへの分岐追加。ユーザードキュメント新設
- **D-2（任意・後続）**: Usage API（`group_by[]=api_key_id`・`bucket_width=1d`）で `last_used_at` を充填（`shouldUpdateLastUsedAt` 経由）
- 制約の明記: Admin API は個人アカウント・Claude Enterprise・Claude Platform on AWS では利用不可。キー新規発行は不可（管理のみ）。Admin API Key は組織の最高権限級 NHI であることを接続 UI で警告する

### Phase C-2: 存在の同期（§6.1 の「存在が取れる」クラス）

- `syncCredentialPresence` を `scan-helpers.ts` に追加し、GitHub Deploy Key / GCP SA キー・API キー / AWS IAM Access Key / Cloudflare Account API Token の 4 スキャナに配線（取得の部分失敗時は消失判定をスキップ）
- §7 のガードを `isArchiveBlockedByIssuer` に集約し、消失・切断済みを許可条件に追加
- 要対応 #1 / #5 の条件に消失を反映、#7（アーカイブ後も発行元に存在）を追加
- マイグレーション不要（列は Phase A で追加済み）。既存の自動検出 Credential は次回スキャンで再検出された時点で `source_integration_id` が付く（発行元で既に消えている行は付かず、手動管理のまま）

依存関係: A → B、A → D は必須。C は独立（D より先を推奨。D が最終的な切断挙動の上に載るため）。C-2 は C の後。推奨順序は **A → B → C → C-2 → D**。

## 12. 決定事項ログ（2026-08 対話レビュー）

中心になる決定（2 状態・書き手の分離・導出）の背景は [ADR 008](../adr/008-two-state-inventory-lifecycle.md) を参照。

| 論点 | 決定 | 理由 |
|---|---|---|
| status の設計 | 事実（`issuer_*`）と意思（`status` / `planned_action`）を列で分離 | 1 列に 2 つの書き手が居ると last-writer-wins で人間の判断が消える |
| 3 状態の状態機械（`waiting_for_*` を保存） | **却下** → 導出に変更 | 遷移十数本とレース条件の管理コストに対し、導出なら「事実を書くだけ」で同じ UX を実現できる。複数理由の共存も表現可能 |
| 発行元失効時の自動アーカイブ | しない | 失効済みかつ設置先が残る鍵こそ要対応であり、隠すべきでない |
| 「発行元一覧からの消失」の扱い | 失効と区別し `issuer_missing_since` に記録 | 権限変更・部分失敗でも消えて見えるため、確度の低い情報で状態を変えない |
| スキャナによる Credential の archive | しない（Location のみ archive する） | Location は存在自体が追跡対象・自己修復する。Credential は人間の enrichment を持ち、削除判断はユーザーが行う（AWS スキャナの既存方針と整合） |
| `nhi_links` の削除 | 全面廃止 | リンクは「失効した鍵がどこに残っているか」の導出（§5 #4/#5）に必須。復活遷移とも両立しない |
| hard delete | 「切断（関連データも削除）」のみに限定 | 解約・作り直し時の一括削除の利便性は残す |
| integrations の切断（データ保持） | 行を残し `disconnected` に | 接続履歴のトラブルシュート価値。Location の FK 破綻も回避 |
| 手動管理 Credential のアーカイブ | ガードなしで許可 | 実態を検証できない以上、人間の判断に委ねるしかない（ユーザー了承済み） |
| 自動検出 Credential（状態 API なし）のアーカイブ | 発行元に存在する間は拒否（2026-09 追加） | スキャナは一覧から存在を確認できており、「存在を検知できているのにアーカイブできる」は revoke 忘れ事故そのもの。再検知しても archived を復元しないため、隠れたままになる問題があった。`issuer_status` ではなく `issuer_missing_since` で「消えた」を判定する |
| 再検知時の archived 行の扱い | 自動復元しない。要対応 #7 で知らせる | 人間が判断してアーカイブしたものを機械が戻すと意図が消える。ガードにより通常は発生しない |

## 13. キーの入れ替え

ローテーションで別のキーが発行されたとき、古い Credential の情報を新しい Credential に引き継ぐ。決めた理由は [ADR 034](../adr/034-credential-replacement.md) を参照。

- 新しい Credential の `replaces_credential_id` に古い Credential の ID を入れる。一意制約により、1 つのキーの入れ替え先は 1 つだけになる
- 実行できる条件: 両方が同じ組織・サービス・キータイプで `active`、どちらもセルフインベントリの管理行ではない、古いキーに入れ替え先がない、新しいキーが入れ替え元にも入れ替え先にもなっていない
- 引き継ぐ項目（それぞれ外せる）

| 項目 | 動作 |
|---|---|
| Location の紐付け | アーカイブ済みとシステム管理のものを除き、新しいキーにも紐付ける。古いキーの紐付けは残す |
| 管理者とオーナーチーム | 管理者は追加だけを行う。組織から外れた人は含めない。オーナーチームは上書きする |
| 用途 | 上書きする |
| 機密レベルとローテーション間隔 | 上書きする |
| ノート | `active` のノートのうち、操作した人が変更できるものに新しいキーを追加する |

- 古いキーで未設定の項目は、新しいキーの値を変えない
- 同時に古いキーを `planned_action = 'revoke'` にできる（既定で選ばれている）
- ローテーションの期日は、新しいキーの `last_rotated_at`、なければ `created_at` から数える（ほかの Credential と同じ）
- 取り消すと `replaces_credential_id` だけを null に戻す
