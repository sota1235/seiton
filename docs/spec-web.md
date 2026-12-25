# Web アプリ詳細仕様（apps/web）

## 1. 画面一覧

| パス | 画面名 | 概要 |
| --- | --- | --- |
| `/` | ルート | 未ログイン時はログイン画面へリダイレクト |
| `/login` | ログイン | Google OAuth によるサインイン |
| `/inbox` | インボックス | 未対応アイテムの一覧・処理 |
| `/inventory` | インベントリ | 全 NHI の台帳（Location/Credential タブ切り替え） |
| `/inventory/:nhiId` | アイデンティティ詳細 | 個別 NHI の詳細・履歴 |
| `/notes` | ノート一覧 | Credential を束ねたノートの一覧・検索・テンプレート管理 |
| `/notes/:noteId` | ノート詳細 | メタデータ・メモ・Credential テーブル・管理者・履歴 |
| `/teams` | チーム管理 | チームの作成・メンバー管理 |
| `/users` | ユーザー管理 | 組織内ユーザー一覧・ロール変更 |
| `/policies` | ポリシー設定 | ガバナンスルールの管理 |
| `/integrations` | インテグレーション管理 | 外部サービスとの接続管理 |
| `/integrations/:id` | インテグレーション詳細 | 接続設定の確認・変更、認証情報の更新、切断 |
| `/integrations/:id/scan-logs` | スキャン履歴 | 詳細ページの「スキャン履歴」タブ。スキャン実行履歴の一覧・詳細（admin のみ。`docs/spec-scan-logs.md`） |

---

## 2. 各画面の詳細仕様

### 2.1 ログイン画面（`/login`）

**概要**
MVP では Google OAuth のみでサインイン。初回ログイン時は organization を自動作成（Google Workspace の組織単位）。

**UI 要素**
- ロゴ・キャッチコピー
- "Google でサインイン" ボタン
- サインインを拒否したときのエラー表示（`error` クエリのコードから固定の文言を引く。`apps/web/src/lib/login-error.ts`）

**ロジック**（`apps/web/src/lib/sign-in-callback.ts`）
1. Google OAuth 認証成功後、未登録の利用者を `users` テーブルに登録する（組織が無ければ `organization` を作成し、その最初の利用者を admin にする）
2. 組織の判定: ID トークンの `hd` クレーム（利用者が属する Google Workspace / Cloud Identity の組織のドメイン）を `organization.domain` として登録・照合する
   - **メールアドレスのドメインでは判定しない**。gmail.com などの個人アカウントは互いに無関係な利用者が同じドメインを共有し、会社のアドレスで作った個人の Google アカウントはその会社の管理下に無い（退職後も本人が使い続けられる）ため
   - `hd` の無いアカウント（個人の Google アカウント）は受け入れない。`/login?error=WorkspaceAccountRequired` へ戻し、ログイン画面に理由を表示する
   - 登録済みの利用者は所属する組織を変えない（`hd` があることは毎回確認する）
   - 無効化されたユーザー（§2.8）は受け入れない。`/login?error=AccountDeactivated` へ戻し、ログイン画面に理由を表示する
3. 認証後は `/inbox` にリダイレクト。セッションの期限と検証は §3「セッション」を参照

---

### 2.2 インボックス（`/inbox`）

**概要**
対応が必要なアイテムを一覧表示し、その場でアクションを実行する「初動」の画面。

**アイテム種別**

| 種別 | トリガー | アイコン |
| --- | --- | --- |
| `unlinked` | スキャンで Location を検知したが Credential が未登録 | 🔗 未紐付け |
| `risk` | ポリシー違反（過剰権限・長期未更新など）を検知 | ⚠️ リスク |
| `rotation_due` | ローテーション期限切れ / 期限近接（7日前・当日・超過） | 🔄 ローテーション |
| `note_unattached` | active なノートに 1 つも紐付いていない active な Credential が存在 | 📓 Note未紐付け |
| `audit` | 定期棚卸しの確認依頼 | 📋 棚卸し |

**画面レイアウト**

```
┌─────────────────────────────────────────────────────┐
│ Inbox                              [フィルタ▼] [既読] │
├─────────────────────────────────────────────────────┤
│ ┌─────────────────────────────────────────────────┐ │
│ │ ⚠️ リスク          2時間前                      │ │
│ │ GitHub Actions Secret: STRIPE_KEY (repo-A)      │ │
│ │ roles/owner 相当の過剰権限が検知されました        │ │
│ │                     [詳細を見る] [対応済みにする] │ │
│ └─────────────────────────────────────────────────┘ │
│ ┌─────────────────────────────────────────────────┐ │
│ │ 🔗 未紐付け        5時間前                      │ │
│ │ Google Cloud Secret Manager: db-password (my-project)    │ │
│ │ このシークレットの実態が未登録です                │ │
│ │             [Slack で確認を送る] [手動で入力する] │ │
│ └─────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────┘
```

**フィルタ**
- 種別（unlinked / risk / rotation_due / note_unattached / audit）
- インテグレーション（GitHub / Google Cloud / AWS）
- リスクレベル（Critical / High / Medium / Low）

**各アイテムのアクション**

| 種別 | アクション |
| --- | --- |
| `unlinked` | `Slack で確認を送る`（JIT Enrichment 開始）/ `手動で入力する`（詳細画面へ）/ `無視する`（dismiss） |
| `risk` | `対応済みにする`（手動解消マーク）/ `詳細を見る`（詳細画面へ）/ `スヌーズ`（7日後に再通知） |
| `rotation_due` | `ローテーション済みにする` / `スヌーズ`（7日後に再通知） |
| `note_unattached` | Credential 詳細へ遷移し、既存ノートへの紐付けまたは新規作成を行う |
| `audit` | `問題なし（継続）` / `削除済みにする` / `オーナー変更` |

**ステータス遷移**

```
open → in_progress → resolved
              ↓
           snoozed（期限後に open に戻る）
open → dismissed（無視。アイテムから非表示になるが記録は残る）
```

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
| リスクレベル | Critical / High / Medium / Low / None |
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
| リスクレベル | Critical / High / Medium / Low / None |

**共通機能**
- フリーワード検索（Secret 名・サービス名・リポジトリ名）
- フィルタ: リスクレベル / インテグレーション / 紐付け状態
- ソート: 最終スキャン日時 / リスクレベル / 名前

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
- `rotation_period_days` を NHI ごとに設定する。未設定の場合はポリシーのベースラインルール（デフォルト 90 日）が適用される
- 設定すると risk-assessment-job の定期バッチが期限を監視し、期限切れ・近接時に `rotation_due` Inbox アイテムを自動生成する
- 「ローテーション済みにする」ボタンを押すと `last_rotated_at` を現在日時で更新し、関連する `rotation_due` アイテムを `resolved` にする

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

画面レイアウト・実効値の解決ルール・API 仕様の詳細は `docs/spec-note.md` を参照。

---

### 2.6 ポリシー設定（`/policies`）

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
**自動で連携されるもの（GitHub / AWS / Google Cloud 等）のみを表示する**。手動 Location はインテグレーションを持たない（`docs/spec-location-service-type.md` 参照）。

**一覧の行**（`integration-list.tsx`）

| 列 | 内容 |
| --- | --- |
| 名前 + 要約 | 表示名と、種別・接続先を見分ける 1 行要約（`integration-summary.ts`。例: `GitHub ・ App ID 123456`、`1Password ・ 同期タグ seiton ・ 同期候補 3 件`）。認証情報が未設定なら「認証情報未設定」を併記 |
| 最新のスキャン | 最新の実行のステータスバッジと日時。履歴がなければ「未スキャン」 |
| スキャン実行 | 日常操作として一覧にも置く（`integration:trigger_scan`） |

**詳細ページ**（`/integrations/:id`。`[id]/layout.tsx` がヘッダーとタブを描画）

- ヘッダー: 表示名・種別・最終スキャン（最新の実行が完走していなければその状態を併記）と、日常操作（**スキャン実行**、1Password は **同期対象を管理** + 未承認候補の件数バッジ）
- タブ: **概要**（`/integrations/:id`）・**スキャン履歴**（`/integrations/:id/scan-logs`。`integration:view_scan_logs` のみ）
- 概要タブ「接続設定」: 表示名（**変更**）・認証情報（**更新** / **設定**、「インベントリで見る」リンク）・種別ごとの接続先情報（GitHub: App ID / Installation ID、Google Cloud: 認証方式 / Organization / Project ID / Service Account、Cloudflare: Account ID、AWS: IAM ロール ARN / リージョン（**接続設定を編集**）/ ExternalId（表示のみ）、1Password: 同期タグ / アカウント URL）
- 概要タブ「切断」: 切断の説明とキー失効手順への導線、**切断** ボタン（`integration:delete`）。日常操作から離して置く
- 切断済み（disconnected）の接続は一覧に出ないが、詳細ページは参照できる（操作は出さず、スキャン履歴を接続の記録として確認できる）

**接続後の変更操作**（いずれも admin のみ、詳細ページの「接続設定」から）

- **表示名の変更**: 接続や認証情報には影響しない
- **認証情報の更新**: 設定済みの認証情報を上書きする（ローテーション時に使用）。保存済みの値は表示できないため、全項目を入力し直す。上書き後は App ID 等の表示情報も新しい認証情報の内容に更新される

**GitHub App 接続フロー**
- 接続ダイアログで App ID・Installation ID・Private Key を入力して保存する（認証情報は credentials DB に暗号化して保存する。秘密鍵の検証は §3.7）
- GitHub App は組織ごとのインテグレーションとしてのみ登録する。プロセス共通の環境変数（`GITHUB_APP_*`）による連携は廃止した（全組織が同じ App を共有することになり、テナントを分離できないため）
- web は接続時に GitHub への接続テストを行わない。App ID / Installation ID / Private Key の組み合わせが正しいかは、スキャン時に scanner が検証する

**GitHub からのチーム同期**（`/teams` の **GitHub から同期**。`team:create` のみ）
- `GET /api/teams/sync-github` が GitHub のチーム一覧を返し、`POST /api/teams/sync-github`（body: `{ mode: 'all' }` / `{ mode: 'selected', teamNames }`）が同名のチームを作成する（既存の同名チームはスキップ。メンバーは取り込まない）
- チームは必ず **セッションの組織が接続している GitHub インテグレーション**（切断済みを除く）の認証情報で取得する（`apps/web/src/lib/github-teams.ts`）。複数ある場合は名前でまとめる。同期する内容はリクエストから受け取らず、`POST` でもサーバー側で GitHub から取り直す
- 未接続・認証情報未設定は 400、GitHub からの取得失敗は 502 で、利用者にそのまま表示できる文言を返す。GitHub のエラーメッセージ自体は返さずログに残す
- GitHub App に Organization permissions の **Members: Read-only** が必要（スキャンには不要）

**AWS 接続フロー**
1. 接続フォームに、組織の **ExternalId**（`awsExternalIdForOrganization`。サーバーがセッションの組織から決める表示専用の値で、組織 ID と同じ）を表示する。利用者はこれを IAM ロールの信頼ポリシーの `sts:ExternalId` の条件に設定する
2. IAM ロール ARN（読み取り専用ポリシーをアタッチ済みのロール）とリージョンを入力して保存する
3. web は AWS の認証情報を持たないため、接続時の接続テストは行わない。ロールを引き受けられるかは、スキャン時に scanner が確かめる。信頼ポリシーに ExternalId の条件が無いロールは、スキャン履歴に警告を残してスキャンを続ける（`docs/spec-jobs.md`）

**Google Cloud 接続フロー**
1. Google Cloud プロジェクト ID を入力
2. サービスアカウント JSON キーをアップロード（閲覧専用権限）
3. 接続テストを実行し、成功したら保存

---

### 2.8 ユーザー管理（`/users`）

**概要**
組織内の全ユーザーを一覧表示し、管理者がロール（管理者 / メンバー）の変更と、ユーザーの無効化・有効化を行う画面。

**表示項目**

| カラム | 内容 |
| --- | --- |
| 名前 | ユーザーの表示名。無効化されたユーザーには「無効」バッジを付け、薄い色で表示する |
| メールアドレス | ログイン用のメールアドレス |
| ロール | 管理者 / メンバー（バッジ表示） |
| 所属チーム | 所属するチーム一覧（バッジ） |
| 作成日 | アカウント作成日 |
| 操作 | "…" メニュー（ロールを変更する / 無効化する / 有効化する） |

無効化されたユーザーは、一覧の後ろにまとめて表示する。

**ロール変更フロー**
1. 管理者（admin）が他ユーザーの行の "…" ボタンをクリック
2. ドロップダウンメニューから「ロールを変更する」を選択
3. ロール選択 Dialog が開く（管理者 / メンバーの `<select>`）
4. 「変更する」ボタンで `PATCH /api/users/:userId` を呼び出し

**無効化・有効化フロー**
1. 管理者（admin）が他ユーザーの行の "…" ボタンをクリック
2. 有効なユーザーには「無効化する」、無効化されたユーザーには「有効化する」が表示される
3. 確認 Dialog（「ユーザーを無効化」/「ユーザーを有効化」）の「無効化する」/「有効化する」ボタンで `POST /api/users/:userId/deactivate` / `POST /api/users/:userId/reactivate` を呼び出し

**無効化されたユーザーの扱い**
- サインインできない（ログイン画面に理由を表示する。§2.1）。サインイン中だった場合は、次のアクセスからセッションが使えなくなる（§3「セッション」）
- 行は削除しない。Credential の管理者・チームの所属・監査ログの操作者などの登録内容はそのまま残り、各画面にも表示され続ける
- 管理者・チームメンバーなどを選ぶ選択肢には出ない（`GET /api/users` は既定で有効なユーザーだけを返す。§3.6）。API を直接呼んでも、新たに管理者・チームメンバーとして割り当てることはできない（`packages/db/src/services/tenant-validation.ts` の `userBelongsToOrg` / `usersBelongToOrg` が、無効化されたユーザーを組織に属していないものとして扱う。応答は他組織のユーザーを指定したときと同じ）
- Slack からの回答は、seiton のユーザーに対応付けない（§3.8）
- 有効化すると、ロールは無効化の前のまま戻る。無効化より前に発行されたセッションは使えるようにならず、サインインし直す必要がある

**制約**
- 自分自身のロール変更・無効化はできない（自分の行には "…" メニューを表示しない）
- member ロールのユーザーには "…" メニューを表示しない
- ユーザーを管理できる人（有効な管理者）が 0 人になることはない。操作できるのは有効な管理者だけで、自分自身は対象にできないため、操作した本人が必ず残る。複数の管理者が同時に互いを降格・無効化した場合は、先に処理された側だけが成功し、後から処理された側は「この操作を行う権限がありません」のエラーになる（§3.6）

---

## 3. Internal API 設計

Next.js の Route Handler（`/api/*`）として実装。Web UI からの利用に加え、slack-app からの内部呼び出しにも対応する。

### 認証・認可

- **Web UI → API**: Auth.js のセッション Cookie
- **slack-app → API**（`/api/internal/*`）: 共有シークレット（`Authorization: Bearer <INTERNAL_API_SECRET>`）。操作対象の組織は web 側の設定で固定する（§3.8）。アプリ層での Google-signed ID Token の検証は**未実装**で、デプロイ環境では web の前段の IAP が slack-app のサービスアカウントだけを通す
- **認可**: 全 API ルートで Subject-Action-Resource パターンの RBAC チェックを実施。権限不足時は 403 を返す。各ルートは `withAuth({ permission: [resource, action], params, body, mapError }, handler)` で権限チェック・パスパラメータ／ボディの Zod 検証・サービス層エラーの HTTP 変換を宣言し、ハンドラには検証済みの入力だけが渡る（`apps/web/src/lib/api-auth.ts` / `api-route.ts`）。宣言に収まらない独自フローを持つルートは `requirePermission(authCtx, resource, action)` の early return を直接使う
- **ボディの検証**: `body` を宣言したルートは、ボディが JSON として読めない（不正な JSON・空）場合に `400 { "error": "Invalid JSON" }` を返し、スキーマに合わない場合に `400 { "error": <Zod の flatten()> }` を返す。ボディを手書きで検証するルートも、JSON として読めないボディは 400 にする（例外のままにすると 500 になり、サーバー側の障害と区別できない）

#### セッション

セッションは Cookie に入った JWT（Auth.js の JWT セッション）で、サーバー側には保存しない。発行した後でも取り消せるよう、**セッションを読むたびに DB 上のユーザーと照らし合わせる**（`apps/web/src/lib/session-token.ts`。Auth.js の `jwt` コールバックとして動くため、proxy・サーバーコンポーネント・API のどこで読んでも同じ検証を通る）。

| 条件 | 扱い |
| --- | --- |
| サインインから 7 日（`SESSION_MAX_AGE_SECONDS`）が過ぎた | 破棄 |
| サインインの時刻（`signedInAt`）を持たない（この仕組みの導入前に発行されたセッション） | 破棄 |
| ユーザーが存在しない・別の組織に属している | 破棄 |
| ユーザーが無効化されている（`users.deactivated_at`） | 破棄 |
| セッションの世代（`sessionVersion`）が `users.session_version` と一致しない | 破棄 |
| DB に問い合わせできなかった・5 秒（`SESSION_CHECK_TIMEOUT_MS`）以内に応答が無かった | 破棄せず、そのリクエストだけ `503` |

- 破棄したセッションは Cookie も削除され、以降は未サインインとして `/login` へリダイレクトされる
- **期限はサインインからの経過時間で決まり、使い続けても延びない。** Auth.js の既定（アクセスのたびに 30 日延長）では、使い続けている限り失効せず、Google 側でアカウントが停止・削除されても seiton には入り続けられる。期限を切ることで、少なくとも 7 日ごとに Google の認証を通し直させる
- **セッションの世代**: `users.session_version` をサインイン時にセッションへ写す。無効化のたびに 1 増やすため、無効化より前に発行されたセッションは、ユーザーを有効化しても無効のまま（乗っ取りを疑って無効化したアカウントを戻したときに、盗まれたセッションまで戻さない）
- ロールは検証のたびに DB の値へ更新する（降格・昇格は次のアクセスから反映される）
- **DB に問い合わせできなかった場合**（接続できない・応答が返ってこない等）は、有効とも無効とも決めない。有効として通せば無効化したユーザーが障害中に使い続けられ、破棄すれば DB が一瞬つながらなかっただけでアクセス中の全員がサインアウトされるため。セッションに確認できなかった印（`sessionCheckFailed`）を付けて Cookie は残し、`auth()` が返すセッションはユーザーを特定する項目を空にして `error: 'SessionCheckUnavailable'` を載せる。proxy（`apps/web/src/proxy.ts`）と `withAuth` はこれを見て `503`（`Retry-After: 5`・`Cache-Control: no-store` 付き）を返す。印は次に読むときに外して確認し直す。サインインの途中で問い合わせできなかった場合は、サインインを失敗させる
  - 確認には待つ上限（5 秒）を設けている。この確認は proxy がリクエストのたびに行うため、DB が応答を返さないまま（フェイルオーバー中など）だと、上限が無ければサインイン済みの全員の画面が公開ページも含めて固まる
  - proxy の確認の直後に DB へ届かなくなった場合も同じ扱いにする。`withAuth` は組織・ユーザーを読めなければ `503` を返し、ダッシュボードのレイアウトは `/login` へ送らずに同じ案内を表示する
  - Cookie を消すか残すかは Auth.js の内部の動作（`jwt` コールバックが `null` を返す・例外を投げると削除、トークンを返すと発行し直す）に依存している。Auth.js を更新しても前提が崩れていないことは `apps/web/src/lib/auth.test.ts` が実際の Auth.js を通して確かめる
- API は `withAuth`（`resolveAuthContext`）でも DB のユーザーを引き直し、無効化されていれば `401` を返す（セッションの検証を通り抜けた場合の二重の確認）
- `auth()` の戻り値を直接使うコードは、`session.user.id` / `session.user.organizationId` が空でないことを確かめてから使うこと（確認できなかったセッションでは空になる）

### 3.1 認証

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/auth/session` | 現在のセッション情報 |

### 3.2 Inbox

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/inbox` | アイテム一覧取得（クエリ: type/status/integration/risk_level） |
| `PATCH` | `/api/inbox/:id` | アイテムのステータス更新 |
| `POST` | `/api/inbox/:id/snooze` | スヌーズ設定（body: `{ days: number }`） |
| `POST` | `/api/inbox/:id/dismiss` | 無視（dismiss） |

**GET /api/inbox レスポンス例**
```json
{
  "items": [
    {
      "id": "inbox_xxx",
      "type": "risk",
      "status": "open",
      "severity": "high",
      "title": "過剰権限の検知",
      "description": "roles/owner が付与されています",
      "locationId": "loc_xxx",
      "nhiId": "nhi_xxx",
      "createdAt": "2025-01-10T10:00:00Z"
    }
  ],
  "total": 42,
  "page": 1
}
```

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
- Slack 経由の Enrichment（`POST /api/internal/enrichment`）では、`slackUserId` から解決したユーザー（解決方法は §3.8）が既定の管理者になる。解決できない場合のみ管理者なしで作成される。Slack からは `adminUserIds` を指定できない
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

リクエスト・レスポンスの詳細は `docs/spec-note.md` §7 を参照。

### 3.5 ポリシー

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
| `GET` | `/api/users` | 組織内の有効なユーザー一覧（currentUserId, currentUserRole を含む）。`?includeDeactivated=true` を付けると無効化されたユーザーも返す |
| `PATCH` | `/api/users/:userId` | ユーザーのロール変更（admin のみ。自分自身は変更不可） |
| `POST` | `/api/users/:userId/deactivate` | ユーザーの無効化（admin のみ。自分自身は不可） |
| `POST` | `/api/users/:userId/reactivate` | ユーザーの有効化（admin のみ） |

- `GET /api/users` の既定が有効なユーザーだけなのは、この一覧が Credential の管理者・チームメンバーなどの選択肢に使われるため。無効化されたユーザーも表示するユーザー管理画面だけが `includeDeactivated=true` を付ける。各ユーザーは `deactivatedAt`（ISO 8601。有効なら `null`）を持つ
- `PATCH` / `POST` のレスポンスは `{ "user": { "id", "name", "email", "role", "deactivatedAt" } }`
- すでに無効なユーザーの無効化・すでに有効なユーザーの有効化は、何も変更せず `200` を返す（監査ログも残さない）
- 監査ログ: `user.role_update` / `user.deactivate` / `user.reactivate`

**PATCH /api/users/:userId リクエスト例**
```json
{
  "role": "admin"
}
```

**エラーケース**
- `403 Forbidden`: 権限がない（member ロール。ロール変更は `user:manage_roles`、無効化・有効化は `user:deactivate`）/ 処理するまでの間に、操作者が他の管理者によって降格・無効化されていた
- `400 Bad Request`: 自分自身のロールを変更しようとした / 自分自身を無効化しようとした / 不正なロール値
- `404 Not Found`: 対象ユーザーが組織内に存在しない

**同時に操作されたときの整合性**

ロール変更・無効化・有効化は、トランザクションの最初にその組織の行をロックして（`SELECT ... FROM organizations ... FOR NO KEY UPDATE`）組織ごとに直列化し、ロックを取った後で操作者を読み直して「有効で、その操作の権限を持つ」ことを確かめる（`packages/db/src/services/user-service.ts` の `lockUserManagement` / `assertActorCanManageUsers`）。

- ルートの権限チェック（`withAuth`）はトランザクションの外で行うため、それだけでは 2 人の管理者が同時に互いを降格・無効化したときにどちらも通り、有効な管理者が 0 人の組織ができる。直列化したうえで操作者を確かめ直すと、後から処理された側はすでに権限を失っているため `403` になる
- 操作者は自分自身を対象にできないため、成功した操作の後には必ず操作者（有効な管理者）が残る。「最後の管理者かどうか」を数える確認は要らない
- `FOR NO KEY UPDATE` は、`organizations` を参照する行の追加（外部キーの検査が取る `FOR KEY SHARE`）を待たせない。組織の行を更新・ロックする処理は他に無いため、ユーザー管理以外の処理には影響しない
- ユーザーのロール・有効／無効を変える操作を追加するときは、必ず同じ 2 つの関数を最初に呼ぶこと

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
| `POST` | `/api/integrations/:id/scan` | 手動スキャンのトリガー（scanner-job を起動。`trigger: 'manual'` と実行ユーザーを scan_logs に記録） |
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

- 保存済みの認証情報を**読み出す API は存在しない**。Web の如何なるルートからも値を返さない
- 復号するのは、スキャンを実行する scanner-job と、web の GitHub からのチーム同期（§2.7）だけである。後者は復号した GitHub App の認証情報を GitHub API の呼び出しにのみ使い、モジュールの外へ値を渡さない
- したがって更新は部分更新ではなく**全置換**とし、UI のフォームも既存値を出さず常に空で開く
- 認証情報から抽出した非秘密情報（App ID / Installation ID / SA のメールアドレス等）のみ `integrations.config` に保存し、一覧の行の要約・詳細ページの表示に使う。抽出は `@seiton/credentials-db` の `extractPublicIntegrationConfig()` が許可リストで行う
- 表示名変更・認証情報の上書き / 削除は `audit_logs`（`resourceType: integration`）に記録する。記録するのは非秘密情報のみ
- `PATCH` / `PUT` / `DELETE` はいずれも `integration:update` 権限（admin のみ）が必要

### 3.8 Internal（slack-app からの呼び出し専用）

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/internal/locations/:locationId` | Enrichment 用の Location 情報取得（同じ識別子の未紐付け Location を含む） |
| `GET` | `/api/internal/teams` | Enrichment モーダルの管理チーム選択肢 |
| `GET` | `/api/internal/credential-options` | Enrichment モーダルのサービス・キータイプ選択肢 |
| `POST` | `/api/internal/enrichment` | Slack での Enrichment 完了データを受け取り Credential を登録して Location と紐付ける |
| `POST` | `/api/internal/send-dm` | Enrichment の依頼 DM を指定した Slack ユーザーへ送る（「担当者でない」からの転送で使う） |
| `POST` | `/api/internal/inbox` | slack-app が Inbox アイテムを作成する（未実装） |
| `GET` | `/api/internal/notes` | Slack の `external_select` 用ノート検索（クエリ: `q` / `limit`。active のみ）（未実装） |

#### 認証と、操作対象の組織

`/api/internal/*` はセッション Cookie を使わない（`apps/web/src/proxy.ts` の matcher から除外している。除外しないと、Cookie を持たない slack-app の呼び出しがすべて `/login` へリダイレクトされる）。代わりに、配下の全ルートを `withInternalAuth`（`apps/web/src/lib/internal-api-auth.ts`）で包む。包み忘れは `apps/web/src/app/api/internal/internal-routes.test.ts` が検出する。

| 順 | 検査 | 失敗時 |
| --- | --- | --- |
| 1 | `INTERNAL_API_SECRET` が 32 文字以上で設定されている | 500 |
| 2 | `Authorization: Bearer <INTERNAL_API_SECRET>` が一致する（タイミング安全な比較） | 401 |
| 3 | `SLACK_ORGANIZATION_ID`（web の環境変数。`organizations.id`）が設定されている | 500 |
| 4 | `x-organization-id` ヘッダが付いている場合、3 の値と一致する | 403 |

- **操作対象の組織は 3 の設定値だけで決まる。** 呼び出し側は組織を指定できない（以前は `x-organization-id` ヘッダの値をそのまま使っており、共有シークレットを持つ呼び出し元が任意の組織を読み書きできた）。4 は、古い slack-app が別の組織を名指しして呼んだ場合に、黙って設定値の組織を操作してしまわないための検査で、ヘッダは無くてよい
- Slack アプリは 1 つのワークスペースにインストールする前提のため、web 1 デプロイにつき Slack と連携できる組織は 1 つ。複数の組織で使うには、Slack のチーム ID と組織の対応をデータとして持つ変更が要る（未対応）
- 共有シークレットは web と slack-app の双方が持つ。デプロイ環境では web の前段に IAP があり、slack-app はサービスアカウントの自己署名 JWT を `Proxy-Authorization` に付けて IAP を通過する。IAP が検証済みであることを示すヘッダ（`x-goog-iap-jwt-assertion`）や Google-signed ID Token の、アプリ層での検証は未実装

#### 入力の制限

- `slackUserId` / `targetSlackUserId` は Slack のユーザー ID（`U` か `W` で始まる英大文字と数字）だけを受け付ける。`chat.postMessage` の `channel` はチャンネル ID やチャンネル名も受け付けるため、形式を絞らないと DM の宛先としてチャンネルを指定できてしまう
- DM の本文は `locationId` から引いた Location の内容だけで組み立てる。呼び出し側から文面は渡せない
- Location の識別子・パス・サービス名は外部サービスから取り込んだ値のため、Slack の mrkdwn として解釈されないようエスケープする（`@seiton/shared` の `escapeSlackMrkdwn` / `slackInlineCode`）。あわせて `verbatim: true` を指定し、素の URL やチャンネル名が自動でリンクに変換されないようにする
- DM のボタンが持つ値は `{ "locationId": "..." }` のみ

#### Slack ユーザーと seiton ユーザーの対応付け

`POST /api/internal/enrichment` は、回答した Slack ユーザーを次の順で seiton のユーザーに対応付ける（`apps/web/src/lib/slack-users.ts`）。対応付いたユーザーが監査ログの操作者・`enriched_by`・既定の管理者になる。

1. `users.slack_user_id` が一致する、設定された組織の有効なユーザー
2. いなければ Slack の `users.info` でメールアドレスを取得し、**Slack が確認済みとしている場合に限り**、同じメールアドレスを持つ設定された組織の有効なユーザー。見つかれば `users.slack_user_id` に書き込み、監査ログ `user.slack_link`（`actorType: system`）を残す
3. どちらでも見つからない場合（seiton にサインインしたことがない人・無効化されたユーザー（§2.8）・ボット・ゲスト・Slack の呼び出しに失敗した場合）は対応付けずに登録を続ける。操作者は不明として記録される

2 には Bot Token Scope `users:read.email` が必要。

#### Slack クライアントの設定

web から Slack への呼び出し（`apps/web/src/lib/slack.ts` の `SLACK_CLIENT_OPTIONS`）は次のとおり。設定が実際の SDK でどう働くかは `slack-client-options.test.ts` がモックなしで確かめる。

- タイムアウト 10 秒・再試行なし・レート制限時は待たずに失敗。失敗時は `send-dm` が 502 を返す（`@slack/web-api` の既定は最大 10 回・約 30 分の再試行で、その間 web のリクエストが返らなくなるため）
- `attachOriginalToWebAPIRequestError: false`。既定では、通信エラー（タイムアウト・接続断）のエラーに HTTP クライアントの元のエラーが付き、そこにリクエストヘッダ（`Authorization: Bearer <ボットトークン>`）が含まれる。エラーをログに出すとトークンがログに残るため、付けさせない。slack-app の Bolt クライアントにも同じ設定を入れている（`apps/slack-app/src/app.ts`）

**POST /api/internal/enrichment リクエスト例**
```json
{
  "locationId": "loc_xxx",
  "slackUserId": "U012ABCDEF",
  "credential": {
    "serviceId": "svc_xxx",
    "keyTypeId": "kt_xxx",
    "purpose": "本番決済処理",
    "permissions": { "source": "manual", "freeText": "全決済データの読み書き・払い戻し" },
    "ownerTeamId": "team_xxx",
    "sensitivityLevel": "critical"
  }
}
```

`credential` の項目は Credential 作成 API と共通（`credentialInputSchema`）。同じ識別子を持つ未紐付けの Location は、指定しなくても同じ Credential に紐付く。ノートへの追加（`noteId`）は未実装。

**POST /api/internal/send-dm リクエスト例**
```json
{
  "locationId": "loc_xxx",
  "targetSlackUserId": "U012ABCDEF"
}
```

---

## 4. レスポンスヘッダー

すべてのレスポンス（ページ・API・静的ファイル・リダイレクト）に、`apps/web/next.config.ts` の `headers()` で次のヘッダーを付ける。セキュリティ関連の値は `apps/web/src/lib/security-headers.ts` で組み立てる。

| ヘッダー | 値 | 目的 |
| --- | --- | --- |
| `X-Robots-Tag` | `noindex, nofollow` | 社内向けツールのため検索エンジンにインデックスさせない |
| `Content-Security-Policy` | 下記 | 読み込めるリソースと、埋め込み・フォーム送信先の制限 |
| `X-Frame-Options` | `DENY` | 他サイトへの iframe 埋め込みの禁止（`frame-ancestors` に対応していないブラウザ向け） |
| `X-Content-Type-Options` | `nosniff` | `Content-Type` と異なる種類として解釈させない |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | 外部サイトへはオリジンだけを送る |
| `Strict-Transport-Security` | `max-age=31536000` | 以後 1 年間は HTTPS でだけ接続させる |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` | 使っていないブラウザ機能の無効化 |

`X-Powered-By` は出さない（`poweredByHeader: false`）。

### 4.1 Content-Security-Policy

```
default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:;
font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self';
form-action 'self' https://accounts.google.com; frame-ancestors 'none'
```

- このアプリは外部のスクリプト・スタイル・フォント・画像・iframe を読み込まないため、読み込み元は `'self'` に限定している。**外部のリソースを使う機能を足すときは、ポリシーで読み込み元を許可すること**（許可しないとブラウザが黙って遮断し、画面の一部だけが動かなくなる）
- `script-src` の `'unsafe-inline'` は外せていない。Next.js はページのデータをインラインスクリプトで埋め込むため、外すには nonce が必要で、nonce はリクエストごとに変わるので全ページを動的に描画しなければならない（`/docs` は静的に生成している）。このため、**インラインスクリプトの実行は防げない**。効いているのは、外部スクリプトの読み込み・外部への `fetch`・埋め込み・`<base>` の差し替え・フォーム送信先の制限である
- `'unsafe-eval'` は開発時（`next dev`）だけ許可する。本番で eval を使うコードを読み込むと違反になる
- `form-action` に Google のサインイン画面を含めているのは、ログインボタン（Server Action のフォーム）を JavaScript の読み込み前に押すと、フォーム送信への応答が Google へのリダイレクトになるため。`form-action` はリダイレクト先にも適用され、`'self'` だけではサインインできなくなる
- `Strict-Transport-Security` に `includeSubDomains` を付けていないのは、配信するホストのサブドメインすべてに HTTPS を強制することになり、どのドメインで配信するかを知らないアプリ側では決められないため

### 4.2 クライアントに配信するモジュール

クライアントコンポーネントから辿れるモジュールは、Node.js の組み込みモジュール（`node:crypto` 等）を import してはならない。1 か所でも辿れるとバンドラがブラウザ用のポリフィルを同梱し、ポリフィルが読み込み時に eval を試すため CSP の違反にもなる。`apps/web/src/lib/client-bundle.test.ts` が import を辿って検査する。クライアントとサーバーの両方が使う定数は、依存のないモジュール（例: `apps/web/src/lib/integration-limits.ts`）に置く。
