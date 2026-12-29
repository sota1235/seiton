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
| `/notes/:noteId` | ノート詳細 | ノート情報・メモ・Credential テーブル・管理者・履歴 |
| `/teams` | チーム管理 | チームの作成・メンバー管理 |
| `/users` | ユーザー管理 | 組織内ユーザー一覧・招待・ロール変更・組織から外す |
| `/policies` | ポリシー設定 | 廃止。空のページだけが残っている（[ADR 014](../adr/014-retire-risk-engine.md)） |
| `/settings/services` | 設定: サービス | サービス定義の管理（`docs/specs/spec-unified-service.md`）。`/settings` もここへ移る |
| `/settings/api-tokens` | 設定: API トークン | API トークンの発行・失効（`docs/specs/spec-cli.md`） |
| `/settings/organization` | 設定: 組織 | 参加のしかた（招待のみ / 指定ドメインを許可）・Slack 通知・組織情報・デプロイ情報 |
| `/docs` | ドキュメント | 利用者向けドキュメント（`docs/specs/spec-user-docs.md`） |
| `/integrations` | インテグレーション管理 | 外部サービスとの接続管理 |
| `/integrations/:id` | インテグレーション詳細 | 接続設定の確認・変更、認証情報の更新、切断 |
| `/cli/authorize` | CLI のログイン承認 | `seiton auth login` が開く画面。トークンの名前・スコープ・有効期限を確認して承認すると、`127.0.0.1` で待つ CLI にコードを渡す |
| `/integrations/:id/history` | 接続の変更履歴 | 詳細ページの「変更履歴」タブ（admin のみ） |
| `/integrations/history` | すべての接続の変更履歴 | 切断・削除した接続の分も含む（admin のみ） |
| `/integrations/:id/scan-logs` | スキャン履歴 | 詳細ページの「スキャン履歴」タブ。スキャン実行履歴の一覧・詳細（admin のみ。`docs/specs/spec-scan-logs.md`） |

---

## 2. 各画面の詳細仕様

### 2.1 ログイン画面（`/login`）

**概要**
Google OAuth のみでサインインする。どの組織に入るかはメールアドレスで決める（[ADR 024](../adr/024-organization-creation-and-joining.md)）。

**UI 要素**
- ロゴ・キャッチコピー
- "Google でサインイン" ボタン
- ログインを拒否したときの理由（`?error=`）

**ロジック**
1. Google が `email_verified: true` を返さないアカウントは拒否する
2. 組織を上から順に判定する（`packages/db/src/services/sign-in-service.ts`）
   1. すでに `users` にいる → その組織
   2. `organization_invitations` にある → 招待した組織。ロールは招待で決めたもの
   3. メールアドレスのドメインが `organization_allowed_domains` にある → その組織の member。ただし、その組織から外された人は入れない
   4. 環境変数 `SEITON_ORG_CREATORS`（メールアドレスのカンマ区切り）に含まれる → 新しい組織を作り、その admin
   5. どれでもない → 拒否し、管理者に依頼するよう案内する（`/login?error=NoOrganization`）
3. 認証後は `/inbox` にリダイレクト

---

### 2.2 インボックス（`/inbox`）

**概要**
対応が必要なものを一覧する「初動」の画面。タスクは保存せず、開くたびにインベントリの状態から導出する。原因が解消されると自動で消えるため、「対応済み」「スヌーズ」などの操作はない（理由は [ADR 008](../adr/008-two-state-inventory-lifecycle.md)）。

**タスク種別**（`apps/web/src/lib/task-types.ts`）

| 種別 | 出る条件 |
| --- | --- |
| `leaked` | 漏洩したキーが、まだ使えるか台帳にない（[spec-leak-matching.md](spec-leak-matching.md) §4） |
| `unlinked` | Credential に紐付いていない Location がある |
| `expired` | 発行元が決めた有効期限（`issuer_expires_at`）を過ぎた Credential がある |
| `rotation_due` | ローテーション周期を過ぎた Credential がある |
| `expiring_soon` | 有効期限またはローテーションの期日まで 30 日以内の Credential がある。ローテーションは周期の 3 分の 1 を上限にし、周期が短い鍵が常に出続けるのを防ぐ。廃止予定のものと、発行元で失効・消失したものは含めない |
| `note_unattached` | active なノートに 1 つも紐付いていない Credential がある |
| `revoke_pending` / `issuer_dead` / `issuer_missing` / `links_all_dead` / `dead_key_deployed` / `integration_disconnected` / `archived_but_present` | ライフサイクルの要対応。条件は `docs/specs/spec-inventory-lifecycle.md` §5 |

**画面**

- 種別ごとのタブと件数。0 件の種別のタブは出さない（選んでいるタブは残す）。選んだタブは URL の `tab` に残る
- 50 件ずつ表示し、開いているページは URL の `page` に残る。種別や絞り込みを変えると 1 ページ目に戻る。対応が進んでページがなくなったら最後のページを開く
- 「自分のタスクだけ」での絞り込み（URL の `myTask`）。自分が管理者か、自分のチームがオーナーチームのものを出す
- 各タスクから、対象の Location / Credential の詳細へ移動して対応する
- GitHub Issues を接続していれば、対象から Issue を作成し、紐付けを解除できる。同期した担当者と、Issue が完了・確認できないことも出す（[spec-issue-tracker.md](spec-issue-tracker.md)）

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
| Credential | 紐付いている Credential の名前（複数なら 1 件目と残りの件数）。稼働中のものを優先し、なければ「未紐付け」 |
| 最終スキャン | 最後にスキャンで確認された日時 |

#### Credential ビュー（何のキーか）

キーの種類ごとにグルーピング。

| カラム | 内容 |
| --- | --- |
| サービス | Stripe / AWS IAM / Google Cloud Service Account など |
| キータイプ | API Key / IAM Access Key / SA Key など |
| 権限スコープ | 付与されているロール・スコープの概要 |
| 設置場所 | 何箇所の Location にデプロイされているか。0 箇所なら「未紐付け」 |
| オーナーチーム | 管理するチーム |
| 最終ローテーション | 最後にローテーションされた日時 |

**共通機能**
- フリーワード検索（Secret 名・サービス名・リポジトリ名）
- フィルタ: サービス / タイプ（サービスを選ぶと指定できる） / 紐付け状態（Location のみ） / 稼働中・アーカイブ
- ソート: 最終スキャン日時 / 名前

---

### 2.4 Credential / Location の詳細（`/inventory/credentials/:credentialId`・`/inventory/:nhiId`）

**概要**
1 件の Credential または Location について、情報・管理者・紐付け・変更履歴をまとめて見る画面。

**見出し**
- Credential は名前を出す。名前がなければ「サービス / キータイプ」にする
- Location は識別子を出す
- バッジは、対応が必要な状態とアーカイブ済みのときだけ付ける。稼働中・紐付け済みには付けない
- 操作は「編集する」「アーカイブする」（Credential は「廃止予定にする」も）。アーカイブ済みのときは「復元する」

**セクション**

| Credential | Location |
|---|---|
| 廃止予定のメモ（廃止予定のときだけ） | Location 情報 |
| Credential 情報 | 紐付けされた Credential |
| 管理者 | 管理者 |
| 紐付けされた Location | 同一 Credential の他の Location（あるときだけ） |
| 所属ノート | 変更履歴 |
| 変更履歴 | |

- 権限は、記録があるときだけ Credential 情報の中に出す
- 紐付けされた Credential はすべて出す。アーカイブしても紐付けは残るため、稼働中のものを先に並べる
- 変更履歴は直近の 5 件を出し、それより多ければ「すべての変更履歴を見る」から履歴ページへ進む

**編集**
- 「編集する」を押すと、情報のセクションが編集フォームに変わる。編集は audit_log に記録する
- 保存などの操作に失敗したときは、理由を表示し、入力を残す

**Location の編集・アーカイブ**
- **手動で登録した Location（`integration_id IS NULL`）と、切断済みのインテグレーションが検出した Location だけ操作できる**。接続中のインテグレーションが検出した Location は次回のスキャンで元に戻り、seiton が管理する Location は切断時に自動で解消されるため、ボタンを無効にする（API も 400 で拒否する）
- アーカイブしても Credential との紐付けは残り、あとから復元できる（`docs/specs/spec-inventory-lifecycle.md`）

**紐付ける対象の検索**
- 「Credential を登録」「Location を追加」のダイアログでは、既存の候補を名前（識別子）・サービス・タイプで絞り込んで選ぶ。タイプはサービスを選ぶと指定できる
- Location の候補は未紐付けのものだけを出す

**ローテーション周期の設定**
- `rotation_period_days` を Credential ごとに設定する。未設定の場合は期限を見ない
- 最終ローテーション日時（なければ作成日時）から周期を過ぎると、Inbox に `rotation_due` として出る
- 期日が近づくと `expiring_soon` として出る（日数は §2.2 の表を参照）
- `last_rotated_at` を更新すると、タスクは消える
- 期日が近い・過ぎた Credential は Slack にも通知する（`docs/specs/spec-slack-app.md` §7）

---

### 2.5 ノート（`/notes`・`/notes/:noteId`）

**概要**
複数の Credential を「決済基盤」「退職者Xの引き継ぎ対象」といった業務上のまとまりとして束ね、メモ書き・管理者・管理チームをグループ単位で管理する画面。

**主な機能**
- 一覧の検索・カテゴリ・ステータスでの絞り込みとページは URL に残り、詳細から戻っても保たれる
- ノートの作成・編集・アーカイブ・削除。作成時にメモをテンプレートから書き始められる（「標準テンプレート」は組織作成時に初期データとして投入され、以後は自由に編集可能）
- メモテンプレートの管理（`note:manage_templates` 保持者のみ）
- Credential の一括追加・除外（N:N）。詳細画面ではテーブル形式で機密レベル・ローテーション間隔・Location 設置数を表示し、**Location に紐付いていない Credential に「未紐付け」バッジ**を付ける。追加する候補は、名前・用途の検索とサービス・キータイプで絞り込める
- ノート管理者の追加・削除、管理チームの設定

**Credential 詳細画面との連携**
- `/inventory/credentials/:credentialId` に「所属ノート」セクションを表示（Location 詳細には表示しない）

画面レイアウト・実効値の解決ルール・API 仕様の詳細は `docs/specs/spec-note.md` を参照。

---

### 2.6 ポリシー設定（廃止）

理由は [ADR 014](../adr/014-retire-risk-engine.md) を参照。

---

### 2.7 インテグレーション管理（`/integrations`）

**概要**
外部サービスとの接続設定を管理する。一覧は「状態の見渡し」に絞り、1 行 = 1 接続で、行全体が詳細ページ（`/integrations/:id`）へのリンク。設定・認証情報・切断などの操作は詳細ページに置く（一覧に操作を並べると種別固有の操作が増えるたびに行が肥大化するため）。
**自動で連携されるもの（GitHub / AWS / Google Cloud 等）のみを表示する**。手動 Location はインテグレーションを持たない（`docs/specs/spec-location-service-type.md` 参照）。

一覧はスキャンする接続（**スキャン対象**、`/integrations`）と Issue 用の接続（**Issue 連携**、`/integrations/issues`）のタブに分ける。接続済みの一覧と「利用可能なインテグレーション」のどちらも、そのタブの種別だけを出す。詳細から戻ったときと切断した後は、その接続が並ぶタブを開く。

**一覧の行**（`integration-list.tsx`）

| 列 | 内容 |
| --- | --- |
| 名前 + 要約 | 表示名と、種別・接続先を見分ける 1 行要約（`integration-summary.ts`。例: 種別 `GitHub` と `App ID 123456`。1Password は同期タグと「同期候補 3 件」）。対応が必要な状態（「認証情報未設定」「切断済み」）のときだけ、表示名の横にバッジを出す |
| 最新のスキャン | 最新の実行の日時。成功以外のときだけステータスバッジを添える。履歴がなければ「未スキャン」 |
| スキャン実行 | 日常操作として一覧にも置く（`integration:trigger_scan`） |

**詳細ページ**（`/integrations/:id`。`[id]/layout.tsx` がヘッダーとタブを描画）

- ヘッダー: 表示名・種別・最終スキャン（最新の実行が完走していなければその状態を併記）と、日常操作（**スキャン実行**、1Password は **同期対象を管理する** + 未承認候補の件数バッジ）
- タブ: **概要**（`/integrations/:id`）・**スキャン履歴**（`/integrations/:id/scan-logs`。`integration:view_scan_logs` のみ）・**変更履歴**（`/integrations/:id/history`。`integration:view_history` のみ）
- 概要タブ「接続設定」: 表示名（**変更する**）・認証情報（**更新する** / **設定する**、「インベントリで見る」リンク）・種別ごとの接続先情報（GitHub: App ID / Installation ID、Google Cloud: 認証方式 / Organization / Project ID / Service Account、Cloudflare: Account ID、AWS: IAM ロール ARN / リージョン（**編集する**）、1Password: 同期タグ / アカウント URL）
- 概要タブ「切断」: 切断の説明とキー失効手順への導線、**切断する** ボタン（`integration:delete`）。日常操作から離して置く
- スキャンしない種別（`github_issues`）では、スキャンの操作・最終スキャン・スキャン履歴のタブを出さない。接続設定に作成先のリポジトリ（**変更する**）を出す。接続は 1 組織に 1 つなので、接続済みなら「利用可能なインテグレーション」に出さない（[spec-issue-tracker.md](spec-issue-tracker.md)）
- 切断済み（disconnected）の接続は一覧に出ないが、詳細ページは参照できる（操作は出さず、スキャン履歴を接続の記録として確認できる）

**変更履歴**（`integration:view_history`。admin のみ）

- 接続・表示名や接続設定の変更・認証情報の更新と削除・1Password の同期対象の操作・切断を、実行者と日時とともに新しい順に並べる
- 接続設定の過去の値が残るため、admin だけに見せる。誤って貼られた値も、現在の設定から消えた後に履歴には残る
- 関連データも削除して切断した接続は詳細ページがなくなる。その履歴は、一覧の見出しの **変更履歴** から開く `/integrations/history` で確認する。接続の名前は切断の記録から補う

**接続後の変更操作**（いずれも admin のみ、詳細ページの「接続設定」から）

- **表示名の変更**: 接続や認証情報には影響しない
- **認証情報の更新**: 設定済みの認証情報を上書きする（ローテーション時に使用）。保存済みの値は表示できないため、全項目を入力し直す。上書き後は App ID 等の表示情報も新しい認証情報の内容に更新される

**接続フロー**

種別ごとのフォームに、接続先の情報と認証情報を入力し、**接続する** を押す。必要な権限と手順は、利用者向けドキュメント（`apps/web/content/docs/integrations/`）を正とする。

- **GitHub**: GitHub App の App ID・秘密鍵・Installation ID
- **Google Cloud**: seiton が払い出すサービスアカウントへのロール付与、またはサービスアカウントキー（`docs/specs/spec-gcp-keyless.md`）
- **AWS**: 読み取り専用の IAM ロールの ARN とリージョン。信頼ポリシーに画面の ExternalId を設定してもらう
- **Cloudflare / 1Password / Anthropic / OpenAI**: 各サービスのトークン（1Password は `docs/specs/spec-integration-1password.md`）
- **Devin**: service user の API キーと、スキャン範囲（1 つの組織または Enterprise 全体）

> チーム画面の「GitHub から同期」（`POST /api/teams/sync-github`）だけは、画面で登録した接続ではなく環境変数（`GITHUB_APP_ID` / `GITHUB_APP_PRIVATE_KEY` / `GITHUB_APP_INSTALLATION_ID`）を使う。

---

### 2.8 ユーザー管理（`/users`）

**概要**
組織内の全ユーザーを一覧表示し、管理者が招待とロール（管理者 / メンバー）の変更をできる画面。

**表示項目**

| カラム | 内容 |
| --- | --- |
| 名前 | ユーザーの表示名 |
| メールアドレス | ログイン用のメールアドレス |
| ロール | 管理者 / メンバー |
| 所属チーム | 所属するチーム一覧 |
| 操作 | **ロールを変更** / **組織から外す** ボタン |

**招待**
- 管理者が「ユーザーを招待」からメールアドレスとロールを登録する。メールは送らず、本人がログインした時点で参加する
- 参加前の招待は一覧の下の「招待中」に出し、取り消せる。組織の外の人のメールアドレスを含むため、管理者だけに表示する

**組織から外す**（[ADR 025](../adr/025-user-removal.md)）
- 管理者が、自分以外のユーザーを外せる。発行済みのセッションと API トークンはすぐに使えなくなる（セッションは `auth.ts` の `jwt` コールバックで毎回確かめる）
- チームと、Credential / Location / ノートの管理者からも外す。その人だけが管理者だったものは、操作した管理者が引き継ぐ
- 操作の履歴に名前を残すため、`users` の行は消さず `removed_at` を入れる
- 許可したドメインの人でも、外したあとは招待しない限り戻れない。招待で戻ると、新しいユーザーとして作られる

**ロール変更フロー**
1. 管理者（admin）が他ユーザーの行の「ロールを変更」を選ぶ
2. ロール選択 Dialog が開く（管理者 / メンバーの `<select>`）
3. 「変更する」ボタンで `PATCH /api/users/:userId` を呼び出し

**制約**
- 変更したロールは、本人が次に画面を開いたときから反映される（再ログインは不要）
- 自分自身のロールは変更できず、自分自身を外すこともできない（ボタンを表示しない）
- member ロールのユーザーにはロール変更 UI が表示されない

---

## 3. Internal API 設計

Next.js の Route Handler（`/api/*`）として実装。Web UI からの利用に加え、slack-app からの内部呼び出しにも対応する。

### 認証・認可

- **Web UI → API**: Auth.js のセッション Cookie。セッションは、ログインから 7 日で失効する。使い続けても延びず、過ぎると次のアクセスでログイン画面に戻る（[ADR 042](../adr/042-session-absolute-lifetime.md)）。組織から外された人のセッションは、すぐに使えなくなる（[ADR 025](../adr/025-user-removal.md)）。どちらも `auth.ts` の `jwt` コールバックが、読むたびに確かめる
- **CLI 等 → API**: API トークン（`Authorization: Bearer seiton_pat_...`。CLI のブラウザログインは `seiton_at_...`）。`withAuth` がセッションより優先して検証し、無効なら 401（`code`: `TOKEN_INVALID` / `TOKEN_EXPIRED` / `TOKEN_REVOKED`）を返す。`read` スコープの変更系リクエストは 403（`TOKEN_SCOPE`）、`withAuth({ sessionOnly: true })` のルート（トークン管理、ロール・チームの変更、サービス設定、インテグレーションの接続・認証情報・切断）は 403（`TOKEN_NOT_ALLOWED`）。トークンごとの回数の上限を超えると 429（`RATE_LIMITED`。[spec-cli.md](spec-cli.md) §7.6）。ロールの権限チェックはセッションと同じ
- **slack-app → API**: 共有シークレット `INTERNAL_API_SECRET`（`Authorization: Bearer <secret>`）と `x-slack-user-id` ヘッダー（Slack で操作した人）。web がその人を在籍中のメンバーに解決し、その人の組織のデータだけを扱う（[spec-slack-app.md](spec-slack-app.md) §2.2）。メンバーでなければ 403（`NOT_A_MEMBER`）、Slack に確かめられなければ 503（`SLACK_UNAVAILABLE`）。Google-signed ID Token への置き換えは未実装
- **認可**: 全 API ルートで Subject-Action-Resource パターンの RBAC チェックを実施。権限不足時は 403 を返す。各ルートは `withAuth({ permission: [resource, action], params, body, mapError }, handler)` で権限チェック・パスパラメータ／ボディの Zod 検証・サービス層エラーの HTTP 変換を宣言し、ハンドラには検証済みの入力だけが渡る（`apps/web/src/lib/api-auth.ts` / `api-route.ts`）。宣言に収まらない独自フローを持つルートは `requirePermission(authCtx, resource, action)` の early return を直接使う

セッションも API トークンもない API のリクエストは、入口（`proxy.ts`）が 401（`code`: `LOGIN_REQUIRED`）で断る。ログイン画面へは送らない。画面の `fetch` はリダイレクトを追うため、ログイン画面（200）が返ると、画面は保存できたと受け取ってしまう。`error` の文言は、保存に失敗した画面がそのまま表示する。ページへのリクエストは、ログイン画面へ送る。この判定は `page-access.ts` にあり、Lean で性質を証明している（[formal-verification.md](../guides/formal-verification.md)）。

ボディが JSON として読めなければ、400（`code`: `INVALID_JSON`）を返す。ルートで直接読むときは `readJsonBody`（`api-route.ts`）を使う（`pnpm lint` が検査する）。

### キーの値の拒否

「NHI の値は DB に保存しない」を守るため、ボディにキーやトークンの値とみられる文字列があれば、保存せずに 400（`code`: `SECRET_DETECTED`）を返す。レスポンスに値は含めない。

- `runRoute`（`withAuth` / `withInternalAuth` の共通処理）が、入れ子を含むすべての文字列を既定で調べる。オブジェクトのキーも調べる（`permissions.details` のように、キーを自由に決められる項目があるため）。新しいルートも自動で対象になる。ボディを直接読むルートは `secretInputResponse` を自分で呼ぶ（`apps/web/src/lib/secret-input.test.ts` が呼び忘れを検査する）
- 値を受け取ってよいのは、暗号化して credentials DB に保存する認証情報の登録だけで、`secretFields` に項目を宣言する。同じボディでも表示名などは調べる
- 判定は `packages/shared/src/secret-value.ts` で、CLI・MCP・Slack のモーダルと共用する。発行元ごとの形式に合う値と秘密鍵だけを対象にし、`x` が 8 文字以上続く伏せ字と、公開の識別子である AWS のアクセスキー ID は通す。AWS のシークレットアクセスキーのように決まった形のない値は見つけられない

### 3.1 認証

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/auth/session` | 現在のセッション情報 |
| `GET` | `/api/me` | 呼び出し元のユーザー・組織・ロール・認証方式（API トークンならその名前・スコープ・期限） |
| `GET` | `/api/settings/api-tokens` | 自分の API トークン一覧（admin は `?all=true` で組織内の全件）。セッション専用 |
| `POST` | `/api/settings/api-tokens` | API トークンの発行（body: `{ name, scope, expiresInDays }`）。値はこのレスポンスにだけ含まれる。セッション専用 |
| `DELETE` | `/api/settings/api-tokens/:id` | API トークンの失効（admin は他人の分も可）。セッション専用 |
| `GET` / `PUT` | `/api/settings/slack-notification` | 期限の通知を送る Slack チャンネルの取得・変更（body: `{ channelId }`。null で停止）。変更は admin のみ・セッション専用 |
| `PUT` | `/api/settings/deadline-dm` | 期限が近い・過ぎた Credential を、その管理者に DM で送るかの切り替え（body: `{ enabled }`）。admin のみ・セッション専用 |
| `GET` | `/api/settings/slack-notification/channels` | 通知先に選べる Slack チャンネル（`?refresh=true` で取り直す）。admin のみ・セッション専用 |
| `GET` | `/api/teams/:teamId/slack-channels` | チームの通知チャンネルと、呼び出し元が変更できるか（`canManage`） |
| `POST` | `/api/teams/:teamId/slack-channels` | 通知チャンネルの追加（body: `{ channelId }`）。admin とチームのメンバーのみ・セッション専用 |
| `DELETE` | `/api/teams/:teamId/slack-channels/:channelId` | 通知チャンネルの削除。admin とチームのメンバーのみ・セッション専用 |
| `GET` | `/api/teams/:teamId/slack-channel-options` | 追加できる Slack チャンネル（`?refresh=true` で取り直す）。admin とチームのメンバーのみ・セッション専用 |
| `POST` | `/api/cli/auth/authorize` | CLI のブラウザログインの承認（body: `{ name, scope, expiresInDays, codeChallenge }`）。一度きりのコードを返す。セッション専用 |
| `POST` | `/api/cli/auth/exchange` | コードを API トークンに交換（body: `{ code, codeVerifier }`）。セッション不要で、コードと PKCE で認証する。無効なら 400（`code`: `INVALID_CODE`）、有効なトークンの上限に達していれば 409 |

### 3.2 Inbox

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/tasks` | 要対応タスクの一覧と種別ごとの件数（クエリ: `type`（種別または `all`）/ `myTask` / `page` / `limit`（既定 20、最大 100。どちらもなければ全件））。紐付いた Issue（`issueLinks`）と、Issue を操作できるか（`canManageIssues`）、入力の依頼（`inputRequests`）と、依頼できるか（`canRequestInput`）も返す |
| `POST` | `/api/issue-links` | 対象から Issue を作る（body: `subjectType` / `subjectId`。`inventory:update`。API トークン不可） |
| `POST` | `/api/input-requests` | 未紐付けの Location の情報の入力を、Slack の DM で依頼する（body: `locationId` / `userId`。`inventory:update`。API トークン不可）。1 人 1 時間 30 件を超えると 429（`TOO_MANY_REQUESTS`） |
| `DELETE` | `/api/issue-links/:id` | Issue との紐付けを解除する。GitHub の Issue は残る（`inventory:update`。API トークン不可） |

選んだ種別の行のうち、指定したページの分だけを `tasks` に返す。行は種別の順（§2.2 の表の順）に並べ、種別の中では登録の新しい順にする（`expiring_soon` は期限の早い順、`leaked` は状態の順）。ページ数は `pagination`（`page` / `limit` / `totalCount` / `totalPages`）に、全種別の件数は `counts` に入れる。DB からは件数と、ページに入る行だけを取得する。`page` も `limit` もなければ全件を返す（公開済みの CLI 0.1.0 がページを指定できないため）。

### 3.3 インベントリ

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/inventory/locations` | Location 一覧（クエリ: integration/status） |
| `POST` | `/api/inventory/locations` | 手動 Location の作成（`inventory:create`） |
| `PATCH` | `/api/inventory/locations/:locationId` | 手動 Location の更新（識別子・サービス・タイプ・Note、`inventory:update`）。スキャナ由来は 400 |
| `DELETE` | `/api/inventory/locations/:locationId` | 手動 Location の削除（soft-delete + 紐付け解除、`inventory:delete`）。スキャナ由来は 400 |
| `GET` | `/api/inventory/credentials` | Credential 一覧（クエリ: `status` / `serviceId` / `keyTypeId` / `search` / `identifierHint` / `successorFor` / `order`）。`successorFor` を指定すると、そのキーの入れ替え先にできるものだけを返す。最大 1000 件で、続きがあれば `hasMore: true` |
| `POST` | `/api/inventory/credentials` | Credential を作成（`inventory:create`） |
| `GET` | `/api/inventory/credentials/:credentialId/replacement` | 新しいキーに引き継ぐ内容の確認（クエリ: `successorId`。省略すると新しく登録する場合の内容、`inventory:update`） |
| `POST` | `/api/inventory/credentials/:credentialId/replacement` | 古いキー（`:credentialId`）の情報を新しいキーに引き継ぐ（`inventory:update`。新しいキーを同時に登録するなら `inventory:create` も） |
| `DELETE` | `/api/inventory/credentials/:credentialId/replacement` | 入れ替えの記録を取り消す。引き継いだ値は戻さない（`inventory:update`） |
| `POST` | `/api/inventory/credentials/:credentialId/manual-locations` | Location を手動作成して Credential に紐付け（`inventory:create`） |
| `GET` | `/api/inventory/:nhiId` | NHI 詳細（Location + Credential + 履歴） |
| `PATCH` | `/api/inventory/:nhiId` | NHI メタデータ更新（用途・オーナー・機密性等） |
| `GET` | `/api/inventory/:nhiId/history` | アクション履歴一覧 |

**作成時の管理者指定**

Location / Credential を作成するすべての API（`POST /api/inventory/locations`・`POST /api/inventory/credentials`・`POST /api/inventory/credentials/:credentialId/manual-locations`・Enrichment の `PATCH /api/inventory/:nhiId` と `POST /api/internal/enrichment`）は任意の `adminUserIds: string[]`（最大 50 件）を受け取り、`location_admins` / `credential_admins` に登録する。

- **未指定の場合は作成者自身が管理者になる**（管理者不在のリソースを作らないための既定値）。明示的に `[]` を渡した場合のみ管理者なしで作成される
- 作成 UI（Location 追加ダイアログ / Credential 追加ダイアログ）はログイン中のユーザーを初期値として表示し、他のメンバーを追加・削除できる。ユーザー一覧（`GET /api/users`）の取得前・取得失敗時は `adminUserIds` を送らず、サーバー側の既定値に委ねる（管理者不在で作成されるのを防ぐため、UI 側で `[]` にフォールバックしてはならない）
- Slack 経由の Enrichment（`POST /api/internal/enrichment`）では、回答した人が管理者になる。メンバーに解決できない人は登録できない
- 他組織のユーザーを指定した場合は 400（`INVALID_ADMIN`）を返す
- 本体レコードと管理者は同一トランザクションで登録し、監査ログの `after.adminUserIds` に記録する
- 作成後の追加・削除は各詳細画面の管理者セクション（`/api/inventory/:nhiId/admins`・`/api/inventory/credentials/:credentialId/admins`）から行う

**権限（`permissions`）の形**

Credential の作成・更新で受け取る `permissions` は、`{ source, summary?, freeText?, details? }` か `null`。画面・CLI・Slack は手入力の `{ source: 'manual', freeText }` だけを送る。

- `summary` は 200 文字、`freeText` は 5000 文字まで
- `details` は任意のキーと入れ子を持てる。入れ子は 8 段まで（配列とオブジェクトを 1 段と数える）、JSON にした長さは 10,000 文字まで。超えると 400 を返す（上限は `packages/shared/src/permissions.ts`）
- スキャナが書き込む `details` は、この検証を通らない。大きさは接続先が決める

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

### 3.5 ポリシー（廃止）

理由は [ADR 014](../adr/014-retire-risk-engine.md) を参照。

### 3.6 ユーザー

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/users` | 組織内ユーザー一覧（currentUserId, currentUserRole を含む） |
| `PATCH` | `/api/users/:userId` | ユーザーのロール変更（admin のみ。自分自身は変更不可） |
| `DELETE` | `/api/users/:userId` | ユーザーを組織から外す（admin のみ・セッションのみ。自分自身は不可） |
| `GET` | `/api/invitations` | 参加前の招待の一覧（`user:invite` 権限。admin のみ） |
| `POST` | `/api/invitations` | 招待する（`{ email, role }`。admin のみ・セッションのみ）。招待できなければ 409 |
| `DELETE` | `/api/invitations/:invitationId` | 招待を取り消す（admin のみ・セッションのみ） |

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
| `POST` | `/api/integrations/:id/scan` | 手動スキャンのトリガー（スキャンしない種別は 400。キューに入れて 202 を返す。`trigger: 'manual'` と実行ユーザーを scan_logs に記録） |
| `GET` | `/api/integrations/history` | すべての接続の変更履歴（`integration:view_history`。クエリ: `page` / `limit`） |
| `GET` | `/api/integrations/:id/history` | 接続の変更履歴（`integration:view_history`。クエリ: `page` / `limit`） |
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

- 保存済みの認証情報を**読み出す API は存在しない**。スキャン用の認証情報を復号するのは scanner-job のみ。Web が復号するのは Issue 用の接続（`github_issues`）だけで、GitHub の呼び出しに使う（[spec-issue-tracker.md](spec-issue-tracker.md)）。どちらも、Web の如何なるルートからも値を返さない
- したがって更新は部分更新ではなく**全置換**とし、UI のフォームも既存値を出さず常に空で開く
- 認証情報から抽出した非秘密情報（App ID / Installation ID / SA のメールアドレス等）のみ `integrations.config` に保存し、一覧の行の要約・詳細ページの表示に使う。抽出は `@seiton/credentials-db` の `extractPublicIntegrationConfig()` が許可リストで行う
- 表示名変更・認証情報の上書き / 削除は `audit_logs`（`resourceType: integration`）に記録する。記録するのは非秘密情報のみ
- `PATCH` / `PUT` / `DELETE` はいずれも `integration:update` 権限（admin のみ）が必要

### 3.8 Internal（slack-app からの呼び出し専用）

| メソッド | パス | 概要 |
| --- | --- | --- |
| `GET` | `/api/internal/locations/:locationId` | Enrichment 用の Location 情報取得 |
| `POST` | `/api/internal/enrichment` | Slack での Enrichment 完了データを受け取り NHI を更新 |
| `POST` | `/api/internal/input-requests/:locationId/forward` | 入力の依頼を転送する（body: `targetSlackUserId`）。同じ組織のメンバーでなければ 400（`TARGET_NOT_A_MEMBER`）、今の宛先でなければ 409（`REQUEST_NOT_CURRENT`）、1 人 1 時間 30 件を超えると 429（`TOO_MANY_REQUESTS`） |
| `POST` | `/api/internal/input-requests/:locationId/decline` | 入力の依頼に「わからない」と回答する。今の宛先でなければ 409（`REQUEST_NOT_CURRENT`） |
| `GET` | `/api/internal/credential-options` | 入力モーダル用のサービス・キータイプの選択肢 |
| `GET` | `/api/internal/teams` | 入力モーダル用のチーム一覧 |

**POST /api/internal/enrichment リクエスト例**
```json
{
  "locationId": "loc_xxx",
  "additionalLocationIds": ["loc_yyy"],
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

`additionalLocationIds` は、`locationId` と一緒に紐付ける同じ識別子の Location。空配列なら `locationId` だけに、省略すると同じ識別子のすべてに紐付ける。識別子が違う・ほかの組織・アーカイブ済み・すでに紐付いている ID は無視する。`locationId` がすでに紐付いていれば 409（`ALREADY_LINKED`）。

`noteId` は任意。指定された場合、作成された Credential を該当ノートに追加する（`note_credentials`）。

---

## 4. レスポンスヘッダー

すべてのレスポンス（ページ・API・静的ファイル・リダイレクト）に、`apps/web/next.config.ts` の `headers()` で次のヘッダーを付ける。セキュリティ関連の値は `apps/web/src/lib/security-headers.ts` で組み立てる。そう決めた理由と採用しなかった案は [ADR 041](../adr/041-security-response-headers.md)。

| ヘッダー | 値 | 目的 |
| --- | --- | --- |
| `X-Robots-Tag` | `noindex, nofollow` | 検索エンジンにインデックスさせない |
| `Content-Security-Policy` | 下記 | 読み込めるリソースと、埋め込み・フォームの送信先を制限する |
| `X-Frame-Options` | `DENY` | 他サイトの iframe に埋め込ませない（`frame-ancestors` に対応していないブラウザ向け） |
| `X-Content-Type-Options` | `nosniff` | `Content-Type` と違う種類として解釈させない |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | 外部サイトへはオリジンだけを送る |
| `Strict-Transport-Security` | `max-age=31536000` | 以後 1 年間は HTTPS でだけ接続させる |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` | 使っていないブラウザの機能を無効にする |

`X-Powered-By` は出さない（`poweredByHeader: false`）。

### 4.1 Content-Security-Policy

```
default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:;
font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self';
form-action 'self' https://accounts.google.com; frame-ancestors 'none'
```

- 画面は、外部のスクリプト・スタイル・フォント・画像・iframe を読み込まない。そのため、読み込み元を `'self'` に限っている。**外部のリソースを使う機能を足すときは、ポリシーで読み込み元を許可すること**（許可しないと、ブラウザが黙って遮断する）
- `script-src` の `'unsafe-inline'` は外していない。Next.js はページのデータをインラインスクリプトで埋め込む。外すには nonce が要り、nonce を使うとすべてのページをリクエストごとに描画することになる（`/docs` は静的に生成している）。そのため、**インラインスクリプトの実行は防げない**。防げるのは、外部のスクリプトの読み込みと、外部への通信・画像の読み込み・フォームの送信
- `'unsafe-eval'` は、開発時（`next dev`）だけ許可する。本番で eval を使うコードを読み込むと、違反になる
- `form-action` に Google のサインイン画面を含めている。ログインのボタン（Server Action のフォーム）を JavaScript の読み込み前に押すと、応答が Google へのリダイレクトになる。`form-action` はリダイレクト先にも適用されるため、`'self'` だけではサインインできない
- `Strict-Transport-Security` に `includeSubDomains` は付けていない。配信するホストのサブドメインすべてに HTTPS を強制するため、どのドメインで配信するかを知らないアプリ側では決められない。HTTP の応答に付いたこのヘッダーはブラウザが無視するため、ローカル開発（`http://localhost`）には影響しない

### 4.2 ブラウザに配信するコード

本番のポリシーは eval を許可しない。eval を試すコードがブラウザに入ると、画面は動いても違反として記録され、本当の違反と見分けられなくなる。次の 2 つで防ぐ。

- **クライアントコンポーネントから、Node.js の組み込みモジュール（`node:crypto` など）へ辿れないようにする。** 1 か所でも辿れると、バンドラがブラウザ用の代替実装を同梱し、それが読み込み時に eval を試す。`apps/web/src/lib/client-bundle.test.ts` が検査する。落ちたら、クライアントが使う定数や型を、依存のないモジュールへ分ける（例: `integration-limits.ts`）
- **Zod は、eval を試さない設定（jitless）で動かす。** `apps/web/src/instrumentation-client.ts` で、画面のコードより先に設定する。サーバーには影響しない

画面で違反が起きないことは、`apps/web/e2e/security-headers.spec.ts` が確かめる。
