# Web アプリ詳細仕様（apps/web）

## 1. 画面一覧

| パス | 画面名 | 概要 |
| --- | --- | --- |
| `/` | ルート | 未ログイン時はログイン画面へリダイレクト |
| `/login` | ログイン | Google OAuth によるサインイン |
| `/inbox` | インボックス | 要対応タスクの一覧 |
| `/inventory` | インベントリ | 全 NHI の台帳（Location/Credential タブ切り替え） |
| `/inventory/:nhiId` | アイデンティティ詳細 | 個別 NHI の詳細・履歴 |
| `/notes` | ノート一覧 | Credential を束ねたノートの一覧・検索・テンプレート管理 |
| `/notes/:noteId` | ノート詳細 | メタデータ・メモ・Credential テーブル・管理者・履歴 |
| `/teams` | チーム管理 | チームの作成・メンバー管理 |
| `/users` | ユーザー管理 | 組織内ユーザー一覧・ロール変更 |
| `/policies` | ポリシー設定 | **未実装**（空のページだけがある。ナビゲーションには出していない） |
| `/settings/services` | 設定 | サービス定義（`docs/specs/spec-unified-service.md`）と API トークン（`docs/specs/spec-cli.md`）の管理 |
| `/docs` | ドキュメント | 利用者向けドキュメント（`docs/specs/spec-user-docs.md`） |
| `/integrations` | インテグレーション管理 | 外部サービスとの接続管理 |
| `/integrations/:id` | インテグレーション詳細 | 接続設定の確認・変更、認証情報の更新、切断 |
| `/cli/authorize` | CLI のログイン承認 | `seiton auth login` が開く画面。トークンの名前・スコープ・有効期限を確認して承認すると、`127.0.0.1` で待つ CLI にコードを渡す |
| `/integrations/:id/scan-logs` | スキャン履歴 | 詳細ページの「スキャン履歴」タブ。スキャン実行履歴の一覧・詳細（admin のみ。`docs/specs/spec-scan-logs.md`） |

---

## 2. 各画面の詳細仕様

### 2.1 ログイン画面（`/login`）

**概要**
MVP では Google OAuth のみでサインイン。初回ログイン時は organization を自動作成（Google ドメイン単位）。

**UI 要素**
- ロゴ・キャッチコピー
- "Google でサインイン" ボタン

**ロジック**
1. Google OAuth 認証成功後、`users` テーブルに upsert（初回のみ `organization` を作成）
2. 組織の判定: Google アカウントのドメイン（`@example.com`）を `organization.domain` として登録
3. 認証後は `/inbox` にリダイレクト

---

### 2.2 インボックス（`/inbox`）

**概要**
対応が必要なものを一覧する「初動」の画面。タスクは保存せず、開くたびにインベントリの状態から導出する。原因が解消されると自動で消えるため、「対応済み」「スヌーズ」などの操作はない（理由は [ADR 008](../adr/008-two-state-inventory-lifecycle.md)）。

**タスク種別**（`apps/web/src/lib/task-types.ts`）

| 種別 | 出る条件 |
| --- | --- |
| `unlinked` | Credential に紐付いていない Location がある |
| `rotation_due` | ローテーション周期を過ぎた Credential がある |
| `note_unattached` | active なノートに 1 つも紐付いていない Credential がある |
| `revoke_pending` / `issuer_dead` / `issuer_missing` / `links_all_dead` / `dead_key_deployed` / `integration_disconnected` / `archived_but_present` | ライフサイクルの要対応。条件は `docs/specs/spec-inventory-lifecycle.md` §5 |

**画面**

- 種別ごとのタブと件数。選んだタブは URL の `tab` に残る
- 「自分のタスク」での絞り込み（URL の `myTask`）
- 各タスクから、対象の Location / Credential の詳細へ移動して対応する

---

### 2.3 インベントリ（`/inventory`）

**概要**
全社の NHI を俯瞰・検索できる台帳。Location ビューと Credential ビューをタブで切り替え。

#### Location ビュー（どこにあるか）

インテグレーション > プロジェクト/リポジトリ > Secret 名 の階層で表示。

| カラム | 内容 |
| --- | --- |
| Secret 名 | GitHub Actions Secret 名、Google Cloud Secret Manager 名、など |
| インテグレーション | GitHub / Google Cloud / AWS |
| プロジェクト/リポジトリ | 所属するリポジトリ名、Google Cloud プロジェクト名など |
| 紐付け状態 | 紐付け済み / 未紐付け |
| 最終スキャン | 最後にスキャンで確認された日時 |

#### Credential ビュー（何のキーか）

キーの種類ごとにグルーピング。

| カラム | 内容 |
| --- | --- |
| サービス名 | Stripe / AWS IAM / Google Cloud Service Account など |
| 種別 | API Key / IAM Access Key / SA Key など |
| 権限スコープ | 付与されているロール・スコープの概要 |
| 設置場所数 | 何箇所の Location にデプロイされているか |
| オーナー / チーム | 管理者 |
| 最終ローテーション | 最後にローテーションされた日時 |

**共通機能**
- フリーワード検索（Secret 名・サービス名・リポジトリ名）
- フィルタ: インテグレーション / 紐付け状態
- ソート: 最終スキャン日時 / 名前

---

### 2.4 アイデンティティ詳細（`/inventory/:nhiId`）

**概要**
1 件の NHI（Location + Credential のペア、または未紐付けの Location 単体）に関するすべての情報を集約した画面。

**レイアウト**

```
┌───────────────────────────────────────────────────────┐
│ ← インベントリ                                         │
│ GitHub Actions Secret: STRIPE_KEY                     │
│ ⚠️ High Risk                         [対応済みにする]  │
├──────────────────┬────────────────────────────────────┤
│ Location         │ repo-A / GitHub Actions             │
│ Credential       │ Stripe API Key (sk_live_xxxx••••)   │
│ 用途             │ 本番決済処理                         │
│ オーナー         │ @payment-team                       │
│ 機密性レベル     │ Critical                            │
│ 対象データ・権限 │ 全決済データの読み書き・払い戻し     │
│ 最終ローテーション│ 2024-08-01（180日超過）            │
│ ローテーション周期│ 90日                               │
├──────────────────┴────────────────────────────────────┤
│ リスク                                                 │
│  ⚠️ ローテーション期限超過（180日）                    │
│  ℹ️ 本番環境キー                                      │
├───────────────────────────────────────────────────────┤
│ 設置場所 (Locations)                                   │
│  ・repo-A / GitHub Actions                            │
│  ・repo-B / GitHub Actions                            │
├───────────────────────────────────────────────────────┤
│ アクション履歴                                         │
│  2025-01-10 10:00  スキャン検知                       │
│  2025-01-10 10:05  Slack Enrichment 送信              │
│  2025-01-10 14:30  @taro が Enrichment 完了           │
└───────────────────────────────────────────────────────┘
```

**メタデータ編集**
- 用途・目的、オーナー、機密性レベル、ローテーション周期はインライン編集可能
- 編集は audit_log に記録

**Location の編集・削除**
- 画面右上の「編集」「削除」から、Location の識別子・サービス・タイプ・Note を更新、または Location を削除できる
- **手動作成の Location（`integration_id IS NULL`）のみ対象**。スキャナが検出した Location は次回スキャンの upsert で識別子が復元され `deleted_at` もクリアされるため、両ボタンを無効化する（API 側も 400 で拒否）
- 削除は soft-delete（`deleted_at`）で、同一トランザクションで `nhi_links` を削除して Credential との紐付けを解除する
- いずれも `location.update` / `location.delete` として audit_log に記録

**ローテーション周期の設定**
- `rotation_period_days` を Credential ごとに設定する。未設定の場合は期限を見ない
- 最終ローテーション日時（なければ作成日時）から周期を過ぎると、Inbox に `rotation_due` として出る
- `last_rotated_at` を更新すると、タスクは消える

---

### 2.5 ノート（`/notes`・`/notes/:noteId`）

**概要**
複数の Credential を「決済基盤」「退職者Xの引き継ぎ対象」といった業務上のまとまりとして束ね、メモ書き・管理者・管理チームをグループ単位で管理する画面。

**主な機能**
- ノートの作成・編集・アーカイブ・削除。作成時にメモをテンプレートから書き始められる（「標準テンプレート」は組織作成時に初期データとして投入され、以後は自由に編集可能）
- メモテンプレートの管理（`note:manage_templates` 保持者のみ）
- Credential の一括追加・除外（N:N）。詳細画面ではテーブル形式で機密性・ローテーション周期・Location 設置数を表示し、**Location 未登録の Credential を警告バッジで強調**する
- ノート管理者の追加・削除、管理チームの設定

**Credential 詳細画面との連携**
- `/inventory/credentials/:credentialId` に「所属ノート」セクションを表示（Location 詳細には表示しない）

画面レイアウト・実効値の解決ルール・API 仕様の詳細は `docs/specs/spec-note.md` を参照。

---

### 2.6 ポリシー設定（`/policies`・未実装）

> この節は構想で、画面も API もない。実装するときの前提は `docs/specs/spec-jobs.md` §3 を参照。

**概要**
組織のガバナンスルールを定義する。ベースライン（標準）ルールと組織独自のカスタムルールを管理。

**ルールの構造**

```typescript
type PolicyRule = {
  id: string
  name: string           // ルール名
  type: 'baseline' | 'custom'
  enabled: boolean
  severity: 'critical' | 'high' | 'medium' | 'low'
  condition: PolicyCondition
  description: string
}

type PolicyCondition = {
  field: string          // 例: 'permission', 'days_since_rotation', 'sensitivity'
  operator: 'equals' | 'contains' | 'greater_than' | 'less_than' | 'includes'
  value: string | number
}
```

**ベースライン・ルール（編集不可、有効/無効のみ切り替え可）**

| ルール名 | 条件 | デフォルト severity |
| --- | --- | --- |
| Owner権限禁止 | permission contains `roles/owner` | critical |
| Admin権限禁止 | permission contains `admin` | high |
| 90日以上ローテーション未実施 | days_since_rotation >= 90 | medium |
| 未紐付け NHI | credential_linked = false | low |

**カスタムルール**
- 条件フィールド: `permission` / `days_since_rotation` / `sensitivity_level` / `service_type`
- 演算子: `equals` / `contains` / `greater_than` / `less_than`
- アクション: Inbox へ追加 + Slack 通知（将来: 自動 Revoke）

---

### 2.7 インテグレーション管理（`/integrations`）

**概要**
外部サービスとの接続設定を管理する。一覧は「状態の見渡し」に絞り、1 行 = 1 接続で、行全体が詳細ページ（`/integrations/:id`）へのリンク。設定・認証情報・切断などの操作は詳細ページに置く（一覧に操作を並べると種別固有の操作が増えるたびに行が肥大化するため）。
**自動で連携されるもの（GitHub / AWS / Google Cloud 等）のみを表示する**。手動 Location はインテグレーションを持たない（`docs/specs/spec-location-service-type.md` 参照）。

**一覧の行**（`integration-list.tsx`）

| 列 | 内容 |
| --- | --- |
| 名前 + 要約 | 表示名と、種別・接続先を見分ける 1 行要約（`integration-summary.ts`。例: `GitHub ・ App ID 123456`、`1Password ・ 同期タグ seiton ・ 同期候補 3 件`）。認証情報が未設定なら「認証情報未設定」を併記 |
| 最新のスキャン | 最新の実行のステータスバッジと日時。履歴がなければ「未スキャン」 |
| スキャン実行 | 日常操作として一覧にも置く（`integration:trigger_scan`） |

**詳細ページ**（`/integrations/:id`。`[id]/layout.tsx` がヘッダーとタブを描画）

- ヘッダー: 表示名・種別・最終スキャン（最新の実行が完走していなければその状態を併記）と、日常操作（**スキャン実行**、1Password は **同期対象を管理** + 未承認候補の件数バッジ）
- タブ: **概要**（`/integrations/:id`）・**スキャン履歴**（`/integrations/:id/scan-logs`。`integration:view_scan_logs` のみ）
- 概要タブ「接続設定」: 表示名（**変更**）・認証情報（**更新** / **設定**、「インベントリで見る」リンク）・種別ごとの接続先情報（GitHub: App ID / Installation ID、Google Cloud: 認証方式 / Organization / Project ID / Service Account、Cloudflare: Account ID、AWS: IAM ロール ARN / リージョン（**接続設定を編集**）、1Password: 同期タグ / アカウント URL）
- 概要タブ「切断」: 切断の説明とキー失効手順への導線、**切断** ボタン（`integration:delete`）。日常操作から離して置く
- 切断済み（disconnected）の接続は一覧に出ないが、詳細ページは参照できる（操作は出さず、スキャン履歴を接続の記録として確認できる）

**接続後の変更操作**（いずれも admin のみ、詳細ページの「接続設定」から）

- **表示名の変更**: 接続や認証情報には影響しない
- **認証情報の更新**: 設定済みの認証情報を上書きする（ローテーション時に使用）。保存済みの値は表示できないため、全項目を入力し直す。上書き後は App ID 等の表示情報も新しい認証情報の内容に更新される

**接続フロー**

種別ごとのフォームに、接続先の情報と認証情報を入力して保存する。必要な権限と手順は、利用者向けドキュメント（`apps/web/content/docs/integrations/`）を正とする。

- **GitHub**: GitHub App の App ID・秘密鍵・Installation ID
- **Google Cloud**: seiton が払い出すサービスアカウントへのロール付与、またはサービスアカウントキー（`docs/specs/spec-gcp-keyless.md`）
- **AWS**: 読み取り専用の IAM ロールの ARN とリージョン。信頼ポリシーに画面の ExternalId を設定してもらう
- **Cloudflare / 1Password / Anthropic**: 各サービスのトークン（1Password は `docs/specs/spec-integration-1password.md`）

> チーム画面の「GitHub から同期」（`POST /api/teams/sync-github`）だけは、画面で登録した接続ではなく環境変数（`GITHUB_APP_ID` / `GITHUB_APP_PRIVATE_KEY` / `GITHUB_APP_INSTALLATION_ID`）を使う。

---

### 2.8 ユーザー管理（`/users`）

**概要**
組織内の全ユーザーを一覧表示し、管理者がロール（管理者 / メンバー）を変更できる画面。

**表示項目**

| カラム | 内容 |
| --- | --- |
| 名前 | ユーザーの表示名 |
| メールアドレス | ログイン用のメールアドレス |
| ロール | 管理者 / メンバー（バッジ表示） |
| 所属チーム | 所属するチーム一覧（バッジ） |
| 作成日 | アカウント作成日 |
| 操作 | "…" メニュー（ロール変更） |

**ロール変更フロー**
1. 管理者（admin）が他ユーザーの行の "…" ボタンをクリック
2. ドロップダウンメニューから「ロールを変更する」を選択
3. ロール選択 Dialog が開く（管理者 / メンバーの `<select>`）
4. 「変更する」ボタンで `PATCH /api/users/:userId` を呼び出し

**制約**
- 自分自身のロールは変更できない（"…" メニューが非表示）
- member ロールのユーザーにはロール変更 UI が表示されない

---

## 3. Internal API 設計

Next.js の Route Handler（`/api/*`）として実装。Web UI からの利用に加え、slack-app からの内部呼び出しにも対応する。

### 認証・認可

- **Web UI → API**: Auth.js のセッション Cookie
- **CLI 等 → API**: API トークン（`Authorization: Bearer seiton_pat_...`）。`withAuth` がセッションより優先して検証し、無効なら 401（`code`: `TOKEN_INVALID` / `TOKEN_EXPIRED` / `TOKEN_REVOKED`）を返す。`read` スコープの変更系リクエストは 403（`TOKEN_SCOPE`）、`withAuth({ sessionOnly: true })` のルート（トークン管理、ロール・チームの変更、サービス設定、インテグレーションの接続・認証情報・切断）は 403（`TOKEN_NOT_ALLOWED`）。ロールの権限チェックはセッションと同じ
- **slack-app → API**: 共有シークレット `INTERNAL_API_SECRET`（`Authorization: Bearer <secret>`）と `x-organization-id` ヘッダー。Google-signed ID Token への置き換えは未実装
- **認可**: 全 API ルートで Subject-Action-Resource パターンの RBAC チェックを実施。権限不足時は 403 を返す。各ルートは `withAuth({ permission: [resource, action], params, body, mapError }, handler)` で権限チェック・パスパラメータ／ボディの Zod 検証・サービス層エラーの HTTP 変換を宣言し、ハンドラには検証済みの入力だけが渡る（`apps/web/src/lib/api-auth.ts` / `api-route.ts`）。宣言に収まらない独自フローを持つルートは `requirePermission(authCtx, resource, action)` の early return を直接使う

### 3.1 認証

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/auth/session` | 現在のセッション情報 |
| `GET` | `/api/me` | 呼び出し元のユーザー・組織・ロール・認証方式（API トークンならその名前・スコープ・期限） |
| `GET` | `/api/settings/api-tokens` | 自分の API トークン一覧（admin は `?all=true` で組織内の全件）。セッション専用 |
| `POST` | `/api/settings/api-tokens` | API トークンの発行（body: `{ name, scope, expiresInDays }`）。値はこのレスポンスにだけ含まれる。セッション専用 |
| `DELETE` | `/api/settings/api-tokens/:id` | API トークンの失効（admin は他人の分も可）。セッション専用 |
| `POST` | `/api/cli/auth/authorize` | CLI のブラウザログインの承認（body: `{ name, scope, expiresInDays, codeChallenge }`）。一度きりのコードを返す。セッション専用 |
| `POST` | `/api/cli/auth/exchange` | コードを API トークンに交換（body: `{ code, codeVerifier }`）。セッション不要で、コードと PKCE で認証する。無効なら 400（`code`: `INVALID_CODE`）、有効なトークンの上限に達していれば 409 |

### 3.2 Inbox

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/tasks` | 要対応タスクの一覧と種別ごとの件数（クエリ: `type`（種別または `all`）/ `myTask`） |

選んだ種別の行だけを `tasks` に返し、`counts` には全種別の件数を入れる。

### 3.3 インベントリ

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/inventory/locations` | Location 一覧（クエリ: integration/status/risk_level） |
| `POST` | `/api/inventory/locations` | 手動 Location の作成（`inventory:create`） |
| `PATCH` | `/api/inventory/locations/:locationId` | 手動 Location の更新（識別子・サービス・タイプ・Note、`inventory:update`）。スキャナ由来は 400 |
| `DELETE` | `/api/inventory/locations/:locationId` | 手動 Location の削除（soft-delete + 紐付け解除、`inventory:delete`）。スキャナ由来は 400 |
| `GET` | `/api/inventory/credentials` | Credential 一覧（クエリ: service_type/risk_level） |
| `POST` | `/api/inventory/credentials` | Credential を作成（`inventory:create`） |
| `POST` | `/api/inventory/credentials/:credentialId/manual-locations` | Location を手動作成して Credential に紐付け（`inventory:create`） |
| `GET` | `/api/inventory/:nhiId` | NHI 詳細（Location + Credential + リスク + 履歴） |
| `PATCH` | `/api/inventory/:nhiId` | NHI メタデータ更新（用途・オーナー・機密性等） |
| `GET` | `/api/inventory/:nhiId/history` | アクション履歴一覧 |

**作成時の管理者指定**

Location / Credential を作成するすべての API（`POST /api/inventory/locations`・`POST /api/inventory/credentials`・`POST /api/inventory/credentials/:credentialId/manual-locations`・Enrichment の `PATCH /api/inventory/:nhiId` と `POST /api/internal/enrichment`）は任意の `adminUserIds: string[]`（最大 50 件）を受け取り、`location_admins` / `credential_admins` に登録する。

- **未指定の場合は作成者自身が管理者になる**（管理者不在のリソースを作らないための既定値）。明示的に `[]` を渡した場合のみ管理者なしで作成される
- 作成 UI（Location 追加ダイアログ / Credential 追加ダイアログ）はログイン中のユーザーを初期値として表示し、他のメンバーを追加・削除できる。ユーザー一覧（`GET /api/users`）の取得前・取得失敗時は `adminUserIds` を送らず、サーバー側の既定値に委ねる（管理者不在で作成されるのを防ぐため、UI 側で `[]` にフォールバックしてはならない）
- Slack 経由の Enrichment（`POST /api/internal/enrichment`）では、`slackUserId` から解決したユーザーが既定の管理者になる。解決できない場合のみ管理者なしで作成される
- 他組織のユーザーを指定した場合は 400（`INVALID_ADMIN`）を返す
- 本体レコードと管理者は同一トランザクションで登録し、監査ログの `after.adminUserIds` に記録する
- 作成後の追加・削除は各詳細画面の管理者セクション（`/api/inventory/:nhiId/admins`・`/api/inventory/credentials/:credentialId/admins`）から行う

**ノート関連の追加フィールド（将来対応）**
- Credential 一覧 API は各行に `notes: [{ id, title }]` と `noteCount` を含める予定

### 3.4 ノート

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/notes` | ノート一覧（クエリ: q/status/category/teamId/adminUserId/credentialId/locationId） |
| `POST` | `/api/notes` | ノート作成（`note:create`） |
| `GET` | `/api/notes/:noteId` | ノート詳細（メンバー・管理者を含む） |
| `PATCH` | `/api/notes/:noteId` | メタデータ更新・アーカイブ（`note:update`） |
| `DELETE` | `/api/notes/:noteId` | ノート削除（`note:delete`。admin のみ） |
| `POST` | `/api/notes/:noteId/credentials` | Credential を一括追加（`note:manage_members`） |
| `DELETE` | `/api/notes/:noteId/credentials/:credentialId` | Credential を除外（`note:manage_members`） |
| `POST` | `/api/notes/:noteId/admins` | 管理者を追加（`note:manage_admins`） |
| `DELETE` | `/api/notes/:noteId/admins/:userId` | 管理者を削除（`note:manage_admins`） |
| `GET` | `/api/notes/:noteId/history` | 監査ログ一覧 |

**メモテンプレート**

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/note-templates` | 組織のテンプレート一覧 |
| `POST` | `/api/note-templates` | カスタムテンプレート作成（`note:manage_templates`） |
| `PATCH` | `/api/note-templates/:templateId` | カスタムテンプレート更新（`note:manage_templates`） |
| `DELETE` | `/api/note-templates/:templateId` | カスタムテンプレート削除（`note:manage_templates`） |

リクエスト・レスポンスの詳細は `docs/specs/spec-note.md` §7 を参照。

### 3.5 ポリシー（未実装）

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/policies` | ポリシー一覧（baseline + custom） |
| `POST` | `/api/policies` | カスタムポリシー作成 |
| `PUT` | `/api/policies/:id` | カスタムポリシー更新 |
| `DELETE` | `/api/policies/:id` | カスタムポリシー削除 |
| `PATCH` | `/api/policies/:id/toggle` | enabled フラグの切り替え（baseline を含む） |

### 3.6 ユーザー

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/users` | 組織内ユーザー一覧（currentUserId, currentUserRole を含む） |
| `PATCH` | `/api/users/:userId` | ユーザーのロール変更（admin のみ。自分自身は変更不可） |

**PATCH /api/users/:userId リクエスト例**
```json
{
  "role": "admin"
}
```

**エラーケース**
- `403 Forbidden`: `user:manage_roles` 権限がない（member ロール）
- `400 Bad Request`: 自分自身のロールを変更しようとした / 不正なロール値
- `404 Not Found`: 対象ユーザーが組織内に存在しない

### 3.7 インテグレーション

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/integrations` | 接続済みインテグレーション一覧 |
| `POST` | `/api/integrations` | インテグレーション接続（body: type/credentials） |
| `PATCH` | `/api/integrations/:id` | 表示名の変更（body: `displayName` のみ。他のフィールドは 400） |
| `DELETE` | `/api/integrations/:id` | インテグレーション切断。進行中（`queued` / `running`）のスキャンがある間は 409 で拒否する（worker の書き込み中に接続を消さないため。判定窓は `requestScan` の二重実行防止と同じ `SCAN_ACTIVE_WINDOW_MINUTES`） |
| `GET` | `/api/integrations/:id/credential` | 認証情報の**設定有無のみ**を返す（`{ hasCredential: boolean }`。復号値は返さない） |
| `PUT` | `/api/integrations/:id/credential` | 認証情報の上書き（全置換。`integration:update`） |
| `DELETE` | `/api/integrations/:id/credential` | 認証情報の削除（`integration:update`） |
| `POST` | `/api/integrations/:id/scan` | 手動スキャンのトリガー（キューに入れて 202 を返す。`trigger: 'manual'` と実行ユーザーを scan_logs に記録） |
| `GET` | `/api/integrations/:id/scan-logs` | スキャン履歴一覧（`integration:view_scan_logs`。クエリ: `limit` / `cursor`） |
| `GET` | `/api/integrations/:id/scan-logs/:logId` | スキャン実行の詳細（entries 含む。`integration:view_scan_logs`） |

**GitHub App 秘密鍵のバリデーション**

`POST /api/integrations` / `PUT /api/integrations/:id/credential` で GitHub の秘密鍵を受け取る際、保存前に正規化・検証を行う（`@seiton/shared/github-private-key`）。

- コピー & ペーストで壊れがちな形（literal な `\n`、改行のスペース化・欠落、CRLF）は自動修復する
- パースできない鍵（欠損・破損・RSA 以外・パスフレーズ付き）は 400 エラーで拒否する
- 保存する鍵は PKCS#8 形式の PEM に正規化する（octokit の WebCrypto 実装がそのまま扱える形式）
- 秘密鍵の長さは `GITHUB_PRIVATE_KEY_MAX_LENGTH`（16384 文字）を上限とし、Zod でも同じ値で検証する
- scanner 側（`createOctokit`）でも同じ正規化を通す。バリデーション導入前に保存された壊れた鍵をスキャン時に救済し、修復できない場合は原因の分かるエラーメッセージで落とす
- 背景: 壊れた PEM を保存できてしまうと、スキャン実行時に `error:1E08010C:DECODER routines::unsupported` で失敗する

**credential の種別チェック**

`POST /api/integrations` / `PUT /api/integrations/:id/credential` は、インテグレーションの `type` と credential の `type` が一致しない場合 400 を返す。種別違いの credential を保存すると、読み出し側（`readGitHubCredential` 等）が型不一致で null を返し、「認証情報設定済みと表示されるのにスキャンできない」状態になるため。

**認証情報の取り扱い**

- 保存済みの認証情報を**読み出す API は存在しない**。復号できるのはスキャン実行時の scanner-job のみで、Web の如何なるルートからも値を返さない
- したがって更新は部分更新ではなく**全置換**とし、UI のフォームも既存値を出さず常に空で開く
- 認証情報から抽出した非秘密情報（App ID / Installation ID / SA のメールアドレス等）のみ `integrations.config` に保存し、一覧の行の要約・詳細ページの表示に使う。抽出は `@seiton/credentials-db` の `extractPublicIntegrationConfig()` が許可リストで行う
- 表示名変更・認証情報の上書き / 削除は `audit_logs`（`resourceType: integration`）に記録する。記録するのは非秘密情報のみ
- `PATCH` / `PUT` / `DELETE` はいずれも `integration:update` 権限（admin のみ）が必要

### 3.8 Internal（slack-app からの呼び出し専用）

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/internal/locations/:locationId` | Enrichment 用の Location 情報取得 |
| `POST` | `/api/internal/enrichment` | Slack での Enrichment 完了データを受け取り NHI を更新 |
| `POST` | `/api/internal/send-dm` | 情報入力を依頼する DM を別の担当者に転送する |
| `GET` | `/api/internal/credential-options` | 入力モーダル用のサービス・キータイプの選択肢 |
| `GET` | `/api/internal/teams` | 入力モーダル用のチーム一覧 |

**POST /api/internal/enrichment リクエスト例**
```json
{
  "locationId": "loc_xxx",
  "slackUserId": "U12345",
  "credential": {
    "serviceName": "Stripe",
    "keyType": "API Key",
    "purpose": "本番決済処理",
    "permissions": "全決済データの読み書き・払い戻し",
    "teamId": "team_xxx",
    "sensitivityLevel": "critical"
  },
  "noteId": "note_xxx"
}
```

`noteId` は任意。指定された場合、作成された Credential を該当ノートに追加する（`note_credentials`）。
