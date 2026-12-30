# 仕様書: seiton CLI（ローカル AI エージェント向けインターフェース）

> ステータス: **Phase 0・1・3 実装済み**（npm に 0.1.0 を公開済み。MCP は 0.2.0 から）。Phase 4 は未着手。進捗は `docs/IMPLEMENTATION_PLAN.md` Phase 14
> 最終更新: 2026-12-26（実装に合わせて更新。設計時から変えた点は §14）
> 関連: `apps/cli/README.md`（使い方）、`docs/guides/release-cli.md`（公開手順）、`docs/specs/spec-web.md` §3（Internal API）、`docs/specs/spec-inventory-lifecycle.md`、`docs/specs/spec-integration-credential-self-management.md`、`docs/specs/spec-user-docs.md`

## 1. 背景と目的

### 現状の課題

seiton の操作手段は Web UI と Slack の 2 つで、いずれも人間が画面を触る前提になっている。API（`/api/*`）は存在するが Auth.js のセッション Cookie 認証しか受け付けないため、ブラウザの外からは呼べない（本仕様の実装前の状態）。

一方で、開発者の手元では Claude Code / Codex / Cursor 等のコーディングエージェントが、NHI のライフサイクルに直結する作業を日常的に実行するようになっている。

- 外部 SaaS で API キーを発行し、GitHub Actions Secret や Secret Manager に設置する
- キーをローテーションし、設置先を更新する
- 使われなくなったキーを特定し、失効させる

これらは**台帳（seiton）に書き込まれるべき瞬間**だが、エージェントは seiton に触れないため、次回スキャンで `unlinked` として上がってくるまで台帳が実態と乖離する。しかもスキャンで拾えるのは「設置された事実（Location）」だけで、「何のキーか・用途・ローテーション実施」といった Credential 側の情報は人間があとから手で入力するしかない。作業した本人（エージェント）が一番よく知っている情報が、一番記録されにくい構造になっている。

### 目的

- ローカルで動く AI エージェントが seiton を**読める・書ける**ようにする CLI を提供する。人間が使っても便利だが、設計の優先順位はエージェントが第一（§3）
- 「キーを触った直後に台帳を更新する」を、エージェントの作業手順に自然に組み込めるようにする
- Web UI と同じ RBAC・監査ログ・ライフサイクルのガード（システム管理レコードのロック等）をそのまま適用し、CLI が抜け道にならないようにする

### 非目標

- seiton サーバー側の運用コマンド（マイグレーション・シード・障害調査）。既存の `pnpm db:*` や `jobs/scanner` の単発 CLI とは別物
- 発行元（GitHub / Google Cloud / SaaS）でのキーの発行・失効を CLI が代行すること。seiton は台帳であり、発行元の操作はエージェントが各サービスの CLI / API で行い、その**結果を seiton に記録する**のがこの CLI の役割
- seiton 側からエージェントを起動する（逆方向の連携）

---

## 2. 想定ユースケース（エージェント視点）

| # | シナリオ | エージェントの手順（CLI） |
|---|---|---|
| U1 | SaaS の API キーを発行して GitHub Actions Secret に設置した | `service list` でサービス / キータイプの ID を引く → `credential create` → `location list --service github --search <repo>` で設置先 Location を探す（スキャン済みなら存在する）→ `link create`。未スキャンなら `credential add-location` で手動 Location を作る |
| U2 | 「このリポジトリ / プロジェクトに何のキーが置いてあるか」を答える | `location list --search <repo>` → 各 Location に紐づく Credential を `credential get` で確認 |
| U3 | キーをローテーションした | `credential update <id> --last-rotated-at now`（`rotation_due` の要対応が解消される） |
| U4 | 使われていないキーを廃止する計画を立てた | `credential plan-revoke <id> --note "理由"`。実際に失効させたら `credential archive <id>` |
| U5 | 要対応（未紐付け等）を片付ける | `task list --type unlinked` → 該当 Location に対応する Credential を作成 / 紐付け |
| U6 | ノートに書かれた運用手順（失効ガイド等）を読んでから作業する | `note list --q <キーワード>` → `note get <id>` で本文（Markdown）を取得 |
| U7 | インテグレーションのスキャンを起動して結果を確認する | `integration scan <id> --wait` → `integration scan-logs <id>` |
| U8 | 自分（エージェント）が今どの組織・ロール・スコープで動いているか確認する | `whoami` |

U1 が中核。エージェントは「キーを発行した」時点で値・末尾 4 文字・用途・設置先をすべて知っているため、その場で登録できれば Enrichment（Slack での聞き取り）が不要になる。

---

## 3. 設計原則（エージェントファースト）

| # | 原則 | 具体化 |
|---|---|---|
| P1 | **機械可読が既定** | stdout が TTY でなければ JSON を出す。`--format json \| table \| ndjson` で明示切り替え。人間向けの表は TTY のときだけ |
| P2 | **非対話** | 確認プロンプトを出さない。破壊的操作（archive・delete・plan-revoke）は `--yes` が無ければ exit 2 で拒否し、何が起きるかを stderr に出す |
| P3 | **秘密値を受け取らない** | キーの値そのものは引数・環境変数・stdin のいずれでも受け付けない。台帳に必要なのは `identifier_hint`（末尾 4 文字）だけであり、`--hint` に末尾を渡す。エージェントの transcript や shell history に値が残る経路を構造的に作らない（§9） |
| P4 | **自己記述** | `--help` は全サブコマンド・全フラグを網羅する。`seiton schema` が全コマンドの引数を JSON Schema で出力し、`seiton agent-guide` がエージェントのコンテキストに貼れる要約を出す（§8） |
| P5 | **薄いクライアント** | CLI は `/api/*` の HTTP クライアントに徹し、独自のビジネスロジックを持たない。出力は API レスポンスをそのまま返す（フィールドの改名・整形をしない）。契約は 1 か所（API）に集約する |
| P6 | **安定した契約** | 出力フィールド・exit code・コマンド名は semver で管理し、破壊的変更はメジャーバージョンでのみ行う |
| P7 | **冪等・安全側** | 作成系は `--if-not-exists` で既存レコードを再利用できる。`--dry-run` でリクエスト内容だけを表示する |
| P8 | **最小権限** | トークンは `read` スコープが既定。書き込みには `write` スコープを明示的に発行する。RBAC はロールで決まり、トークンで権限は広がらない |
| P9 | **一貫した監査** | CLI 経由の操作も Web と同じ `audit_logs` に残る。どのトークン経由かを識別できる（§7.4） |

---

## 4. 全体構成

```
  開発者の端末                                    seiton（Cloud Run）
┌────────────────────────────────┐              ┌──────────────────────────┐
│ AI エージェント（Claude Code 等） │              │ apps/web                  │
│   │ 子プロセス / MCP            │   HTTPS      │   /api/*  ← withAuth      │
│   ▼                            │  Bearer PAT  │     ├ セッション Cookie     │
│ seiton CLI ────────────────────┼─────────────▶│     └ Personal Access Token│
│   ├ ~/.config/seiton/          │              │   /settings（トークン発行） │
│   └ SEITON_TOKEN / BASE_URL    │              └────────────┬─────────────┘
└────────────────────────────────┘                           ▼ @seiton/db
                                                        PostgreSQL
```

- **パッケージ**: `apps/cli`（`@sota1235/seiton-cli`、bin 名 `seiton`）。モノレポの他パッケージと同じく TypeScript / Vitest / oxlint。利用者の環境では Node.js 22.12 以上で動く
- **依存**: ワークスペース内は `@seiton/shared` のみ（配布時はバンドルする）。**`@seiton/db` に依存しない**（DB へ直接つながない。CLI は必ず API を経由する）
- **実装スタック**: `commander`（コマンド定義）+ `zod`（引数検証・`schema` 出力）。追加の依存は最小限にする（`node:` 標準の `fetch` を使う）
- **配布**: npm registry に公開する。社内では同じパッケージを private registry にも出せる（§4.1）
- **API 契約型**: CLI は API のレスポンスを加工せずに出すため、共有のレスポンス型は持たない。CLI 自身が読むフィールド（ログイン時のトークン情報など）だけを Zod で検証する。web との乖離は、実サーバーに対して CLI を動かす E2E で検知する（§10・§12-5）

### 4.1 配布

公開 npm registry を既定の配布先とし、同じ成果物を private registry（GitHub Packages・Artifact Registry 等）にも公開できるようにする。

- **公開先を固定しない**: `package.json` に `publishConfig.registry` を書かず、公開時に `npm publish --registry <url>` で指定する。公開先ごとに別のソース・別のビルドを持たない
- **利用側の切り替え**: private registry から入れる場合は `.npmrc` に `@sota1235:registry=<url>` を書く。スコープ単位の指定なので、他のパッケージの取得先には影響しない
- **単体で動く成果物**: `esbuild` でバンドルし、`@seiton/shared` を含める（`workspace:*` の依存を公開物に残さない）。`commander` / `zod` / `@modelcontextprotocol/server` はバンドルせず、通常の依存にする。`@napi-rs/keyring` はプラットフォーム別バイナリを持つためバンドルせず、通常の依存にする。private registry 側では、公開 npm へのプロキシ設定か `.npmrc` のスコープ指定により、この依存を取得できる必要がある
- **環境に依存する値を埋め込まない**: 接続先 URL・組織・`proxyAuth` の設定は成果物に含めない。`--base-url` / `SEITON_BASE_URL` / `config.json` で指定する（§5.5）
- **公開物の範囲**: `files` で `dist` と README・LICENSE に限定する。CI と公開時に `apps/cli/check-package.mjs` が、公開物を実際に `npm install` し、含まれるファイルと起動を確かめる
- **公開のしかた**: CLI に関わる変更が `main` に入ると tagpr がリリース PR を作り、マージすると `apps/cli/vX.Y.Z` のタグを付ける（[ADR 039](../adr/039-release-tags-per-product.md)）。このタグで `.github/workflows/publish-cli.yml` が公開 npm に仮置き（`npm stage publish`）し、メンテナが 2 要素認証で承認すると公開される。認証は GitHub Actions の Trusted Publishing（OIDC）で、長期の npm トークンを持たない。手順は `docs/guides/release-cli.md`。private registry への公開は、そちらの認証情報を持つ別のリポジトリ・ワークフローから行う（このリポジトリは public のため）
- **開発時**: `pnpm --filter @sota1235/seiton-cli start <args>` で実行する

パッケージ名は `@sota1235/seiton-cli` とする。`@seiton` スコープは別の npm 利用者のもので使えない（§12-12）。

---

## 5. 認証・認可

### 5.1 Personal Access Token（PAT）

画面で発行し、CI やスクリプトで使うトークン。CLI のブラウザログインは、これとは別の短命なトークンを使う（§5.6）。

| 項目 | 仕様 |
|---|---|
| 発行 | Web UI の `/settings/api-tokens`（設定の「API トークン」タブ）。名前（用途）・スコープ・有効期限を指定。**値は発行時に一度だけ表示**し、以後は表示しない |
| 発行できる人 | admin / member とも自分のトークンを発行できる（§12-6）。他人のトークンは発行・閲覧できない。admin は組織内の全トークンを一覧・失効できる |
| 形式 | `seiton_pat_` + 43 文字（32 バイトの乱数を base64url）。固定プレフィックスにより GitHub Secret Scanning のカスタムパターンや `gitleaks` に登録できる |
| 保存 | SHA-256 ハッシュ（hex 64 文字）と末尾 4 文字（hint）のみ。**値は保存しない**（設計ルール「NHI の値は DB に保存しない」に準拠） |
| 有効期限 | 既定 90 日、最大 365 日。無期限は選べない |
| スコープ | `read` / `write` / `leak_import`。`write` は `read` を含む。`leak_import` は CI 用で、漏洩したキーの取り込みだけができる（[spec-leak-matching.md](spec-leak-matching.md) §6）。CLI のブラウザログインでは選べない |
| 失効 | UI から即時失効（`revoked_at`）。ユーザーの削除・ロール変更は毎リクエストの DB 参照で即時反映（既存 `withAuth` と同じ） |
| 最終使用 | `last_used_at` を更新する。書き込み負荷を抑えるため、前回更新から 5 分以上経過したときだけ更新する |
| 上限 | 1 ユーザーあたり有効トークン 10 個まで（放置トークンの増殖防止） |

### 5.2 API 側の受け入れ（`withAuth` の拡張）

- `Authorization: Bearer seiton_pat_...`（CLI のアクセストークンは `seiton_at_...`。以下、同じ扱い）ヘッダがあれば PAT 認証、無ければ従来のセッション Cookie 認証にフォールバックする。両方あれば PAT を優先する
- PAT 認証の流れ: プレフィックス確認 → SHA-256 → `api_tokens.token_hash` で検索 → 失効・期限切れなら 401 → 紐づくユーザーとロールを DB から取得 → `AuthContext` を組み立てる
- `AuthContext` に `actor`（§7.4）と `token`（`id` / `name` / `scope` / `expiresAt`。セッションなら `null`）を追加する。PAT のヘッダがあれば、無効でもセッションにはフォールバックしない
- **スコープの強制は `withAuth` 内で一律に行う**: `read` トークンで `GET` / `HEAD` 以外のメソッドを呼ぶと 403 `{ error: 'Forbidden', code: 'TOKEN_SCOPE' }`。ルートごとに判定を書かない（漏れを防ぐ）。`leak_import` は `withAuth` の `tokenScope` で許可したルートだけを呼べ、ほかは `GET` も 403 にする。RBAC の `requirePermission` はこれとは独立に従来通り動く
- PAT を受け付けないルート: `/api/auth/*`（Auth.js）、`/api/internal/*`（slack-app 専用の秘密）に加え、画面からだけ行う操作（トークンの発行・失効、CLI ログインの承認、ロール・チームの変更、サービス設定、ノートのテンプレート、インテグレーションの接続・認証情報・切断）。`withAuth` の `sessionOnly` で指定し、403 `TOKEN_NOT_ALLOWED` を返す。PAT で呼べる変更系ルートは `api-token-access.test.ts` で一覧管理し、追加時に判断を強制する
- CSRF: Bearer ヘッダはブラウザが自動付与しないため、PAT 経路に CSRF 対策は不要
- 失敗時のレスポンスは既存と同じ `{ error: string }` に `code` を追加する（`TOKEN_EXPIRED` / `TOKEN_REVOKED` / `TOKEN_SCOPE` / `TOKEN_INVALID` / `TOKEN_NOT_ALLOWED`。更新では `TOKEN_REUSED` も。回数の上限は §7.6）。CLI はこの `code` でヒントを出し分ける（§8.4）

### 5.3 前段プロキシ（Cloud IAP 等）との共存

**設計原則: seiton は前段のプロキシを前提にしない。ただし対応はする。**

- アプリ層の認証（セッション Cookie / PAT / `INTERNAL_API_SECRET`）は seiton 自身で完結し、IAP のヘッダ（`X-Goog-Authenticated-User-*` / `x-goog-iap-jwt-assertion`）を**読まない・信用しない**。IAP は「追加の防御層」であり、外しても seiton の認可は変わらない
- `Authorization` ヘッダは seiton 用に予約する。前段プロキシへの資格情報は **`Proxy-Authorization`** に載せる（IAP はこのヘッダを受け付ける。既存の slack-app → web・デプロイ時のヘルスチェックと同じ流儀）
- クライアント側のプロキシ通過は **opt-in の設定**で有効化し、既定は「何もしない」。slack-app の `WEB_API_ID_TOKEN_AUDIENCE`（未設定なら付与しない）と同じ扱いにする。ただし、seiton 自身が IAP の内側にあると分かっている環境では、ブラウザログイン時に web から CLI へ設定を渡す（下記「自動設定」）

この原則は `docs/TECH_SPEC.md` §5 にも書いている（§12-2）。

#### 現在の staging の事実（リポジトリから確認できること）

- web は Cloud IAP 配下で、IAP の OAuth クライアントは **Google 管理**。この構成では OIDC ID トークンによるプログラマティック認証（`gcloud auth print-identity-token` を含む）を**受け付けない**（`apps/slack-app/src/client/web-api.ts`・`sota1235_terraform#52`）
- そのため slack-app と `deploy-staging.yml` のヘルスチェックは、サービスアカウント（SA）の **self-signed JWT**（`iamcredentials.googleapis.com/...:signJwt` で署名。`iss` = `sub` = SA）を `Proxy-Authorization` に載せて通している
- IAP は `aud` に**リクエストの完全な URL（スキーム + ホスト + パス）との完全一致**を要求する（前方一致不可。実測で確認済み）。slack-app はパスごとにトークンを発行してキャッシュしている

前回の仕様で書いた「gcloud のユーザー資格情報 + `programmatic_clients`」は、IAP をカスタム OAuth クライアントに切り替えない限り使えない。CLI も slack-app と同じ方式に揃える。

#### CLI のプロキシ通過（opt-in）

`auth login` の `--proxy-auth` / `--proxy-service-account` で指定するか、下記の自動設定で受け取り、`config.json` の `proxyAuth` に保存する。既定は `none`。設定は接続先（`baseUrl`）と組で扱い、別の接続先には使わない。

| mode | 動作 | 必要なもの |
|---|---|---|
| `none`（既定） | 何も付けない | - |
| `gcp-iap-self-signed-jwt` | リクエストごとに `aud = <baseUrl><path>` の JWT を `proxyAuth.serviceAccount` の signJwt API で署名し、`Proxy-Authorization: Bearer` に載せる。パス単位でキャッシュし、期限（1 時間）の 5 分前に取り直す | ユーザーが `gcloud auth login` 済みで、その SA に対する `roles/iam.serviceAccountTokenCreator` を持つこと。SA は IAP の `roles/iap.httpsResourceAccessor` を持つこと（例: `seiton-cli-iap@...`。Terraform で作成） |
| `static` | 環境変数 `SEITON_PROXY_TOKEN` の値をそのまま `Proxy-Authorization` に載せる | 別の手段で取ったトークン（IAP を将来カスタムクライアントにした場合の `gcloud auth print-identity-token` や、IAP 以外のプロキシ用） |

```
開発者の端末                                         Google Cloud
┌───────────────┐  ① gcloud auth login（初回のみ）
│ gcloud        │◀──────────────────────────────── Google アカウント認証
└──────▲────────┘
       │ ② gcloud auth print-access-token（CLI が子プロセスで実行。IAM API 呼び出し用）
┌──────┴────────┐  ③ POST iamcredentials …/serviceAccounts/<SA>:signJwt
│ seiton CLI    │     payload: { iss: SA, sub: SA, aud: "https://seiton…/api/me", exp: +1h }
│               │     → 署名済み JWT（パスごとにキャッシュ）
│               │  ④ GET https://seiton…/api/me
│               │     Authorization:       Bearer seiton_pat_…   （seiton が検証）
│               │     Proxy-Authorization: Bearer <JWT>           （IAP が検証）
└──────┬────────┘
       ▼
┌───────────────┐  ⑤ aud の完全一致・SA の IAM ロールを検証し、OK なら転送
│ Cloud IAP     │
└──────┬────────┘
       ▼
┌───────────────┐  ⑥ withAuth が Authorization の PAT を検証（IAP のヘッダは見ない）
│ Cloud Run web │
└───────────────┘
```

- ユーザーの手順は `gcloud auth login` を一度だけ。以後は CLI が ②〜③ を自動で行う。署名済み JWT・アクセストークンは保存せずプロセス内でのみ扱う（§5.5 のキーチェーンにも入れない）
- **自動設定**: web に環境変数 `CLI_IAP_SERVICE_ACCOUNT` を設定すると、承認画面（§5.4）がコールバックの `iap_service_account` で SA を CLI に渡し、CLI は `gcp-iap-self-signed-jwt` として保存する。承認画面を開けるのは IAP を通過したブラウザだけなので、利用者は IAP の有無を意識せず `seiton auth login --base-url <URL>` だけで済む。未設定（IAP のない環境）なら何も渡さない
  - `--proxy-auth` / `--proxy-service-account` の指定と、保存済みの `static` を優先する。保存済みの SA は、管理者の変更に追随できるよう、渡された SA で置き換える。`--with-token` はブラウザを通らないため対象外
  - CLI は `state` が一致するコールバックからだけ受け取り、SA のメールアドレスの形式を検証する。JWT の `aud` は利用者が指定した接続先の URL に固定されるため、不正なサーバーが別の SA を渡しても、他のサイトで使える JWT は得られない
- IAP 層での主体は SA になり「誰が」は seiton 層の PAT で識別する。IAP 側の監査で個人を追いたい場合は、ユーザーごとに SA を分けるか、IAP をカスタム OAuth クライアントへ移行して `static` / 将来の `gcp-iap-id-token` モードでユーザー自身の ID トークンを使う
- `gcloud` が無い・未ログイン・signJwt が 403 のときは `PROXY_AUTH` エラー（exit 8）で必要な手順（`gcloud auth login`、SA への `serviceAccountTokenCreator`）を案内する
- レスポンスに `X-Goog-IAP-Generated-Response: true` が付いていたら IAP に弾かれたと判定し、JSON でないボディをそのまま出さず `PROXY_AUTH` エラーにする（エージェントがログイン画面の HTML を読んで迷わないように）
- `auth status` は `proxyAuth` の設定を表示する。実際に `GET /api/me` を呼ぶため、プロキシを通過できなければ `PROXY_AUTH` で失敗する

#### 実装の共有

self-signed JWT の組み立て（`aud` = 完全 URL、`iss` = `sub` = SA、1 時間、パス単位キャッシュ）は slack-app・デプロイワークフロー・CLI の 3 か所に同じ知識が散る。純粋関数の部分（ペイロード生成・キャッシュキー・期限判定）を `@seiton/shared` に切り出し、署名の呼び出し（`google-auth-library` または gcloud のアクセストークン + `fetch`）だけを各クライアントが持つ形が考えられる（未対応。CLI は独自に実装している）。CLI は `google-auth-library` を依存に入れず、gcloud のアクセストークンと `fetch` で signJwt を呼ぶ。

#### 将来の選択肢

| 方式 | 概要 | 評価 |
|---|---|---|
| `/api/*` を IAP の外に出す | URL マップで `/api/*` を IAP 無効の別バックエンドサービス（同じ Cloud Run）へ振り分ける。IAP はパス単位の除外を持たないためバックエンドを分ける | CLI は PAT だけで動き、gcloud も SA も不要。公開時の本命。認証境界が PAT 一段になるため §5.1 のスコープ・期限・監査が前提 |
| IAP をカスタム OAuth クライアントへ移行 | `programmatic_clients` に gcloud のクライアント ID を登録でき、ユーザー自身の `gcloud auth print-identity-token` が通る | IAP 層でも個人を識別できる。Terraform 側の再構成が必要で、slack-app・デプロイの方式も見直しになる |
| CLI が自前で Google OAuth を実装 | デスクトップ用 OAuth クライアントで refresh token を取り、`audience=<IAP client ID>` でトークン交換 | 上記のカスタムクライアント移行が前提。gcloud 依存は消えるが実装量が増える |

### 5.4 ブラウザログイン（Phase 1）

`gh auth login` / `gcloud auth login` と同様に、ブラウザで承認して CLI にトークンを渡す。npm で配布する CLI の最初の体験になるため、**既定のログイン手段として Phase 1 で提供する**。UI で発行した PAT を標準入力から渡す `auth login --with-token` は、SSH 先など loopback が使えない環境向けに残す。

1. `seiton auth login` が `127.0.0.1` の空きポートで一時 HTTP サーバーを起動し、`state` と PKCE の `code_verifier` を生成する
2. ブラウザで `<base_url>/cli/authorize?port=<port>&state=<state>&code_challenge=<challenge>&v=2` を開く（IAP・Google ログインを通過するのはブラウザ）。開けない場合に備えて URL を stderr にも出す
3. ユーザーがページで「トークンの名前・スコープ・期限」を確認して承認すると、web は承認内容と `code_challenge` を `cli_auth_codes` に保存し（コードはハッシュのみ・有効期限 10 分）、`http://127.0.0.1:<port>/callback?code=...&state=...` に遷移する（コードは `POST /api/cli/auth/authorize` が JSON で返し、遷移は画面側で行う）。遷移先のホストは `127.0.0.1` に固定し、`port` だけを受け取る
4. CLI が `state` を照合し、`POST /api/cli/auth/exchange`（`code` + `code_verifier`）を呼ぶ。web は検証に成功した時点で初めて `api_tokens` を作成し、アクセストークンとリフレッシュトークン（§5.6）をレスポンスで 1 回だけ返す。コードの消費とトークンの作成は同じトランザクションで行い、コードは一度で無効化する
5. CLI が受け取ったトークンを §5.5 の保管先（既定はキーチェーン）に保存する

トークンの値はサーバーに保存しないため、承認時ではなく交換時に生成する。承認後に CLI が交換しなければトークンは作られない。

前段プロキシがある環境では、手順 4 は CLI からの直接のリクエストなので §5.3 の `proxyAuth` が必要になる。

Device Authorization Grant（コード表示 + ポーリング）との比較は §12-8。

### 5.5 トークンの保管（クライアント側）

**OS のキーチェーンを一次保管とする**。ファイル保管は明示的に選んだときと、キーチェーンが使えない環境でのフォールバックに限る。

| OS | 保管先 | 備考 |
|---|---|---|
| macOS | Keychain（login keychain） | 初回アクセス時に「seiton CLI（node）がキーチェーンにアクセスします」の確認ダイアログが出る。「常に許可」でバイナリ単位に記憶される。Node / CLI を更新するとバイナリの署名が変わり再確認になる |
| Windows | Credential Manager | |
| Linux | Secret Service（GNOME Keyring / KWallet 等） | D-Bus 上に Secret Service が動いていることが前提。ヘッドレス・コンテナ・WSL では無いことが多く、フォールバックになる |

- **実装**: `@napi-rs/keyring`（Rust 製、プラットフォーム別のプリビルドバイナリを npm 配布。`keytar` はメンテナンス終了のため使わない）。npm 配布と相性がよく、ユーザー側にビルド環境を要求しない
- **格納単位**: service = `seiton-cli`、account = `<profile>`（既定 `default`）。値は PAT、またはブラウザログインの発行元・アクセストークン・リフレッシュトークンをまとめた JSON。2 つのトークンが食い違わないよう 1 つの値にする。前段プロキシ用の短命な値は入れない
- **メタデータはファイルに置く**: `~/.config/seiton/config.json` に プロファイルごとの `baseUrl` / `proxyAuth` / トークン名・末尾 4 文字・スコープ・期限・`storage: keyring | file` を保存する。トークンは発行元の接続先（`baseUrl`）と組で扱い、`--base-url` などで別の接続先を指定したときは送らない
- **フォールバック**: キーチェーンが使えない場合、`auth login` は `storage: file` に切り替えて `~/.config/seiton/credentials.json`（`0600`）に保存し、stderr に警告を出す。明示的に `--storage file` を渡したときも同様。パーミッションが緩いファイルは読み込み時に警告する
- **CI・非対話環境**: `SEITON_TOKEN` と `SEITON_BASE_URL` 環境変数を使う。キーチェーンには触らない
- **解決順序（先勝ち）**: `SEITON_TOKEN` > 保存済みのトークン（キーチェーンまたは `credentials.json`。どちらに保存したかは `config.json` の `storage` で分かる）。トークンをフラグで受け取ると shell history や `ps` に残るため、`--token` は提供しない
- **MCP サーバー**: 起動時に一度だけキーチェーンから読み、以後は接続先と組でプロセス内に保持する（ツール呼び出しのたびに確認ダイアログが出ないように）。認証で拒否されたときだけ読み直し、アクセストークンが切れていれば更新し、再ログインされていれば新しいトークンでやり直す
- **削除**: `auth logout` はキーチェーンのエントリと `config.json` のトークンメタデータを消す。ブラウザログインは、サーバー側でも失効する（§5.6）

接続先は `--base-url` > `SEITON_BASE_URL` > `config.json` の `baseUrl`。`--profile <name>`（`SEITON_PROFILE`）で複数環境（staging / 本番）を切り替えられる。`http://` は `localhost` / `127.0.0.1` 以外では拒否する。

**エージェントにトークンを見せない**: キーチェーン保管なら、エージェントが `env` を出力しても `~/.config/seiton/` を `cat` してもトークン値は現れない。これが環境変数やファイルよりキーチェーンを既定にする最大の理由である。エージェントは `seiton auth status` で「ログイン済みか・どの組織か・スコープ・期限」だけを知ればよく、トークンの値を知る必要はない。

### 5.6 ログインの更新と失効

ブラウザログインでは PAT を発行せず、短命なアクセストークンとリフレッシュトークンの組を渡す（[ADR 029](../adr/029-cli-refresh-tokens.md)）。**1 件のログインを `api_tokens` の 1 行で表し**、更新しても行は変わらない。そのため、失効は両方のトークンに効き、監査ログからも同じログインとして追える。

| | アクセストークン | リフレッシュトークン |
|---|---|---|
| 形式 | `seiton_at_` + 43 文字 | `seiton_rt_` + 86 文字（ログイン中ずっと変わらない 43 文字 + 更新のたびに変わる 43 文字） |
| 使い道 | `Authorization` ヘッダ。PAT と同じ扱い | 更新と失効だけ。`Authorization` ヘッダでは受け付けない |
| 期限 | 1 時間 | 30 日使わなければ切れる。使い続けても、承認時に選んだ期限（既定 90 日）まで |

**更新**（`POST /api/cli/auth/refresh`）

- どちらのトークンも新しい値に入れ替え、古い値は使えなくする
- 使用済みのリフレッシュトークンが使われたら、盗まれた疑いがあるためログインごと失効し、`TOKEN_REUSED` を返す。理由（`revoked_reason`）は API トークンの一覧に表示する
- レスポンスが CLI に届かないことがあるため、同じ試行のやり直しなら、1 つ前の値にも同じ組を返す。CLI は更新のたびに試行 ID（32 バイトの乱数）を作り、送る前に保管先へ残して、結果が分かるまで同じ値を送る。試行 ID が違えば、盗まれた値が使われたとみなす
- やり直しに答えるのは、新しいアクセストークンが初めて使われるまで。そのあとに同じ試行のリクエストが遅れて届いたら、拒否するだけで失効しない
- 値を保存せずに同じ組を返せるよう、新しい組は 1 つ前の値と乱数（`refresh_salt`）から HMAC で導く。乱数は、新しいアクセストークンが初めて使われたときに消す
- CLI は、期限の 1 分前を過ぎているか、`TOKEN_EXPIRED` / `TOKEN_INVALID` で拒否されたときに更新し、1 度だけやり直す。期限は残り秒数（`expiresIn`）で受け取り、手元の時計のずれに影響されないようにする
- 同じ端末の CLI と MCP サーバーが同時に更新しないよう、設定ディレクトリの `token.lock` で 1 つずつにする。持ち主のプロセスが終わっていればすぐに、動いている様子が 2 分なければその時点で奪う。スリープなどで奪われた側は、更新を送る前に気づいて止まる。保管先に書けないときも、更新を送らずに止まる。ログインとログアウトの書き込みも同じロックを使う

**失効**

- 画面の一覧から、本人は自分のもの、管理者は組織内のすべてを失効できる（PAT と同じ操作）。次のリクエストから効く
- CLI は、ログアウトと再ログインで使わなくなったログインを `POST /api/cli/auth/revoke` で失効する。再ログインでは、新しいものを保存してから、古いものを発行元の接続先で失効する。`--profile` が違うものには触れない
- 失効に失敗しても、ログインとログアウトは成功のまま、警告と画面での失効手順を出す
- `--with-token` で渡された PAT は、別の場所でも使われている可能性があるため失効しない

**互換性**: CLI 0.1.0 はリフレッシュトークンを扱えないため、新しくログインできない（承認画面で更新を促す）。0.1.0 で発行済みの PAT は期限まで使える。

トークンを台帳（Credential）には載せない。理由は [ADR 028](../adr/028-api-tokens-outside-inventory.md)。

---

## 6. コマンド体系

`seiton <resource> <verb> [args] [flags]` の 2 階層に統一する。resource は seiton のデータモデル（Credential / Location / Note / Task / Integration …）と 1:1 に対応させ、UI の用語と揃える。

### 6.1 グローバルフラグ

| フラグ | 既定 | 説明 |
|---|---|---|
| `--format <json\|table\|ndjson>` | TTY: `table` / 非 TTY: `json` | 出力形式。`ndjson` は一覧を 1 行 1 レコードで出す（ストリーム処理向け） |
| `--yes` / `-y` | false | 破壊的操作を確認済みとして実行する（無ければ exit 2。プロンプトは出さない） |
| `--dry-run` | false | API を呼ばず、送るはずのメソッド・パス・クエリ・ボディを JSON で出す（`auth` では使えない） |
| `--base-url` / `--profile` | - | §5.5 |
| `--quiet` / `-q` | false | 成功時に stdout へ何も出さない（exit code だけ使う場合） |
| `--verbose` / `-v` | false | リクエスト・レスポンスの要約を stderr に出す（トークンはマスク） |

### 6.2 コマンド一覧

「新設」は CLI のためにサーバー側へ追加した API（§7）。それ以外は既存の `/api/*` をそのまま呼ぶ。引数の正は `seiton schema` の出力とする。

#### 認証・自己情報

| コマンド | 対応 API | 説明 |
|---|---|---|
| `auth login [--with-token] [--no-browser] [--storage keyring\|file] [--proxy-auth <mode>] [--proxy-service-account <email>]` | `POST /api/cli/auth/exchange`・`GET /api/me`（新設） | 既定はブラウザログイン（§5.4）。`--with-token` は UI で発行した PAT を標準入力から受け取って保存する |
| `auth logout` | `POST /api/cli/auth/revoke` | 保存したトークンを削除し、ブラウザログインなら失効する（§5.6） |
| `auth status` | `GET /api/me` | 接続先・ログイン状態・トークンの出所（keyring / file / env）・スコープ・期限・`proxyAuth` |
| `whoami` | `GET /api/me` | ユーザー・組織・ロール・`authMethod`・トークン名 |

#### Credential

| コマンド | 対応 API |
|---|---|
| `credential list [--status active\|archived\|all] [--service <id>] [--search] [--hint <末尾4文字>] [--order] [--page <n>] [--limit <n>]` | `GET /api/inventory/credentials` |
| `credential get <id>` | `GET /api/inventory/credentials/:id` |
| `credential create --service <id> --key-type <id> --hint <末尾4文字> [--name] [--purpose] [--permissions] [--owner-team <id>] [--sensitivity] [--rotation-days] [--admin <userId>...] [--if-not-exists]` | `POST /api/inventory/credentials` |
| `credential update <id> [--name] [--purpose] [--permissions] [--sensitivity] [--rotation-days] [--last-rotated-at <ISO8601\|now>] [--owner-team <id>\|none]` | `PATCH /api/inventory/credentials/:id` |
| `credential archive <id> --yes` | `DELETE /api/inventory/credentials/:id`（アーカイブ） |
| `credential restore <id>` | `POST /api/inventory/credentials/:id/restore` |
| `credential plan-revoke <id> [--note] --yes` / `credential plan-revoke <id> --clear --yes` | `POST /api/inventory/credentials/:id/planned-action` |
| `credential add-location <id> --identifier <s> --service <id> --type <id> [--name] [--note] [--admin <userId>...]` | `POST /api/inventory/credentials/:id/manual-locations` |
| `credential history <id>` | `GET /api/inventory/credentials/:id/history` |
| `credential admins add <id> --user <userId>` / `credential admins remove <id> --user <userId> --yes` | `POST` / `DELETE /api/inventory/credentials/:id/admins` |

`--if-not-exists` は `--hint` を必須とし、一覧 API を `serviceId` と `identifierHint` で絞り、結果からキータイプも一致する active な行を探し、あれば作成せずそれを返す（`created: false` を付ける）。`identifierHint` での絞り込みに対応していない古いサーバーは全件を返すため、CLI 側でも `identifierHint` を照合する。行に `identifierHint` を含まない古いサーバーでは、重複を作らないようエラーにする。

Credential と Location の一覧 API は、`page` か `limit` を指定するとそのページ（既定 20 件、最大 100 件）と `pagination` を返す。どちらも指定しなければ 1000 件まで返し、続きがあるときは `hasMore` が `true` になる。CLI は表と ndjson のときに、次のページか絞り込みを案内する（stderr）。

#### Location / Link

| コマンド | 対応 API |
|---|---|
| `location list [--service <id>] [--link-status linked\|unlinked] [--status] [--search <s>] [--sort] [--order] [--page <n>] [--limit <n>]` | `GET /api/inventory/locations` |
| `location get <id>` | `GET /api/inventory/:nhiId` |
| `location create --identifier <s> --service <id> --type <id> [--name] [--note] [--admin ...]` | `POST /api/inventory/locations` |
| `location update <id> [--name] [--identifier] [--service] [--type] [--note]` | `PATCH /api/inventory/locations/:id`（スキャナ由来は `--name` のみ。ほかの項目は API が 400） |
| `location archive <id> --yes` / `location restore <id>` | `DELETE` / `POST .../restore` |
| `location history <id>` | `GET /api/inventory/:nhiId/history` |
| `link create --credential <id> --location <id>` | `POST /api/inventory/credentials/:id/links` |
| `link delete --credential <id> --location <id> --yes` | `DELETE /api/inventory/credentials/:id/links` |

#### Note

| コマンド | 対応 API |
|---|---|
| `note list [--search] [--status] [--category] [--team] [--credential <id>] [--page] [--per-page]` | `GET /api/notes` |
| `note get <id>` | `GET /api/notes/:id`（本文 Markdown を含む。U6） |
| `note create --title <s> [--description] [--body-file <path>\|-] [--category] [--owner-team <id>] [--credential <id>...]` | `POST /api/notes` |
| `note update <id> [--title] [--description] [--body-file <path>\|-] [--category] [--owner-team <id>\|none]` | `PATCH /api/notes/:id` |
| `note archive <id> --yes` / `note restore <id>` | `PATCH /api/notes/:id`（`status`） |
| `note credentials add <id> --credential <id>...` | `POST /api/notes/:id/credentials` |
| `note credentials remove <id> --credential <id> --yes` | `DELETE /api/notes/:id/credentials/:credentialId`（API に合わせて 1 件ずつ） |
| `note history <id>` | `GET /api/notes/:id/history` |

本文は長いので引数ではなくファイルで受ける（`-` なら標準入力）。`note delete` は提供しない（admin 限定かつ UI でのみ行う破壊操作。アーカイブで代替）。

#### 要対応・参照データ

| コマンド | 対応 API |
|---|---|
| `task list [--type <all\|unlinked\|rotation_due\|...>] [--my-task] [--page] [--limit]` | `GET /api/tasks`（`--page` か `--limit` を指定すると区切って返す。既定は 1 ページ 20 件。続きがあれば、表では次のページの指定のしかたを stderr に出す） |
| `service list` | `GET /api/settings/services`（サービス・キータイプ・ロケーションタイプの ID を引く。U1 の入口） |
| `team list` | `GET /api/teams` |
| `user list` | `GET /api/users` |

#### Integration

| コマンド | 対応 API |
|---|---|
| `integration list` / `integration get <id>` | `GET /api/integrations`（`get` は一覧から絞る。詳細 API は無い） |
| `integration scan <id> [--wait] [--timeout <sec>]` | `POST /api/integrations/:id/scan` → `--wait` 時は `GET .../scan-logs/:logId` をポーリングする（5 秒間隔・既定の上限 600 秒）。失敗・中断・時間切れは exit 1。`partial` は 0 で、出力の `status` で判別する |
| `integration scan-logs <id> [--limit] [--cursor]` / `integration scan-log <id> <logId>` | `GET .../scan-logs`、`GET .../scan-logs/:logId` |

インテグレーションの接続・認証情報の更新・切断は CLI に**載せない**。秘密値を受け取る操作（P3 に反する）であり、頻度も低い。

#### 漏洩したキー

| コマンド | 対応 API |
|---|---|
| `leak import <report> [--repository]` | `POST /api/leaks/import`（新設）。手元の Git から ID を取り出して送る。値は送らない（[spec-leak-matching.md](spec-leak-matching.md) §2） |

#### エージェント連携（§8）

| コマンド | 説明 |
|---|---|
| `schema [--command <name>]` | 全コマンドの引数・フラグを JSON Schema で出力 |
| `agent-guide [--skill]` | エージェントのコンテキストに貼る要約。`--skill` は Claude Code の `SKILL.md` 形式 |
| `mcp` | MCP サーバー（stdio）として起動（§8.3） |

### 6.3 出力仕様

**成功時（stdout）**: API レスポンスの JSON をそのまま出す（P5）。一覧は `{ "items": [...] }`、単体は `{ "credential": {...} }` のように API の形を維持する。`table` 形式では主要列だけを表示し、`--format json` で全フィールドが取れることを `--help` に明記する。

**失敗時（stderr）**: 次の形に統一する。

```json
{
  "error": {
    "code": "TOKEN_SCOPE",
    "message": "The scope of this API token does not allow this. Run `seiton auth login` again and approve it with write scope.",
    "status": 403,
    "details": { "fieldErrors": {}, "formErrors": [] }
  }
}
```

- `code` は API が返した `code`、無ければ HTTP ステータスから導出（`UNAUTHORIZED` / `FORBIDDEN` / `NOT_FOUND` / `CONFLICT` / `VALIDATION`）。ネットワーク・設定起因は CLI 側で `NETWORK` / `CONFIG` / `PROXY_AUTH` / `USAGE`。`integration scan --wait` は `SCAN_FAILED` / `TIMEOUT`。`leak import` は `INCOMPLETE`
- Zod のバリデーションエラー（`{ error: { fieldErrors, formErrors } }`）は `details` にそのまま入れる。エージェントがどのフラグを直せばよいか分かる
- `message` は人間・エージェント向けの英語 1 文 + 次に取るべき行動（§8.4）

**exit code**

| code | 意味 |
|---|---|
| 0 | 成功 |
| 1 | サーバーが 5xx / 想定外のエラー / 回数の上限（429） / `integration scan --wait` の失敗・時間切れ / `leak import` で履歴の一部を調べられなかった |
| 2 | 使い方の誤り（引数不正・`--yes` 欠落・非対話でのプロンプト要求） |
| 3 | 認証エラー（401。未ログイン・期限切れ・失効） |
| 4 | 権限エラー（403。RBAC またはトークンスコープ） |
| 5 | 対象が見つからない（404） |
| 6 | 競合・ガード（409。システム管理レコードのロック・進行中スキャン等） |
| 7 | バリデーションエラー（400） |
| 8 | ネットワーク・接続先設定・前段プロキシ認証（`PROXY_AUTH`）のエラー |

---

## 7. サーバー側の変更

### 7.1 テーブル `api_tokens`（新設）

| カラム | 型 | 説明 |
|---|---|---|
| `id` | varchar(36) PK | CUID2 |
| `organization_id` | varchar(36) FK → organizations | マルチテナント境界 |
| `user_id` | varchar(36) FK → users | トークンの主体。ユーザー削除時は CASCADE ではなくアプリ側で失効させる |
| `name` | varchar(100) | 用途（例: `claude-code on macbook`） |
| `token_hash` | varchar(64) UNIQUE | SHA-256 hex |
| `identifier_hint` | varchar(50) | 末尾 4 文字 |
| `scope` | varchar(50) | `read` / `write` / `leak_import` |
| `expires_at` | timestamptz NOT NULL | CLI のログインでは、使わないまま過ぎると切れる日時（更新のたびに延びる） |
| `last_used_at` | timestamptz | |
| `revoked_at` | timestamptz | |
| `revoked_reason` | varchar(50) | 自動で失効した理由（`refresh_token_reuse`） |
| `access_expires_at` / `max_expires_at` | timestamptz | CLI のログインだけ（PAT は NULL）。アクセストークンの期限と、使い続けても切れる日時 |
| `refresh_family_hash`（UNIQUE）/ `refresh_secret_hash` / `previous_refresh_secret_hash` / `refresh_salt` / `refresh_attempt_hash` | varchar(64) ×3 / varchar(43) / varchar(64) | CLI のログインだけ。リフレッシュトークンの変わらない部分・今の値・1 つ前の値のハッシュ、やり直しに同じ組を返すための乱数、最後の更新の試行 ID のハッシュ |
| `created_at` / `updated_at` | timestamptz | |

インデックス: `token_hash`（unique）、`(organization_id, user_id)`。マイグレーションは手書きで追加し、journal の `when` は作成時点の実タイムスタンプを使う（`CLAUDE.md`「DB 処理の指針」）。追加後に `pnpm db:erd` を実行する。

あわせて `cli_auth_codes`（`code_hash` / `organization_id` / `user_id` / 承認された `name`・`scope`・トークンの有効日数 / `code_challenge` / `expires_at` / `consumed_at`）を追加する（§5.4）。

### 7.2 API

| メソッド | パス | 認証 | 概要 |
|---|---|---|---|
| `GET` | `/api/me` | セッション / PAT | 現在のユーザー・組織・ロール・`authMethod`・トークン情報（`id` / `name` / `scope` / `expiresAt`）。CLI の疎通確認とログイン状態の表示に使う |
| `GET` | `/api/settings/api-tokens` | セッションのみ | 自分のトークン一覧（admin は `?all=true` で組織内全件）。値は返さない |
| `POST` | `/api/settings/api-tokens` | セッションのみ | 発行。body: `{ name, scope, expiresInDays }`。**レスポンスにだけ値を含める** |
| `DELETE` | `/api/settings/api-tokens/:id` | セッションのみ | 失効。admin は他人のトークンも失効できる |
| `POST` | `/api/cli/auth/authorize` | セッションのみ | ブラウザログインの承認。CLI に渡す一度きりのコードを返す。§5.4 |
| `POST` | `/api/cli/auth/exchange` | なし（コード + PKCE で認証） | ブラウザログインのコード交換。トークンを作成し、**レスポンスにだけ値を含める**。§5.4 |
| `POST` | `/api/cli/auth/refresh` | なし（リフレッシュトークンで認証） | アクセストークンとリフレッシュトークンの更新。§5.6 |
| `POST` | `/api/cli/auth/revoke` | なし（リフレッシュトークンで認証） | ログインの失効。使えない値でも成功を返す。§5.6 |

`/api/me` はサービス層を通さない読み取りのみだが、トークン発行・失効は `packages/db/src/services/api-token-service.ts` に集約し、監査ログ（`api_token.create` / `api_token.revoke`）を記録する。ハッシュ化・乱数生成もサービス層に置き、Route Handler は入力検証だけを行う。

### 7.3 `withAuth` の拡張

`apps/web/src/lib/api-auth.ts` の `withAuth` を §5.2 の通り拡張した。既存のルートは変更なしで PAT を受け付けるため、**受け付けてはいけないルートは `sessionOnly: true` で明示的に除外する**。

### 7.4 監査ログへのトークン記録（決定: `Actor` 判別共用体を書き込み層で強制）

**目的**: 「誰が」（`actor_id` = ユーザー）に加えて「どの経路で」（Web UI か、どの CLI トークンか）を監査ログに残す。同じユーザーでも、本人がブラウザで操作したのか、手元のエージェントが CLI で操作したのかを後から区別できるようにする。

**変更前の状態**: 監査ログの `INSERT` は `createAuditLog()`（`packages/db/src/audit-log-helper.ts`）の 1 か所に集約されている（呼び出しはサービス層 11 ファイル + Route Handler 1 か所で 66 件）。ただし「誰が」は Route Handler が `actorType: 'user', actorId: userId` をリテラルで書いてサービス関数へ渡しており（180 か所）、`actorType` の型 `'user' | 'system' | 'slack_user'` は共有型ではなく 11 ファイルに重複定義されている。認証方式を知っているのは `withAuth` だけなのに、経路の種別を Route Handler が決め打ちしている状態になっている。

**設計**

`@seiton/db` に共有型 `Actor` を置き、`createAuditLog` はこれを受け取る。

```ts
// packages/db/src/actor.ts
export type Actor =
  | { actorType: 'user';       actorId: string }                       // ブラウザ（セッション Cookie）
  | { actorType: 'api_token';  actorId: string; apiTokenId: string }   // CLI。actorId はユーザー ID のまま
  | { actorType: 'slack_user'; actorId: string | null }
  | { actorType: 'system';     actorId: null }

/** 人間の操作か（承認者の記録など、userId を残す判断に使う） */
export function isHumanActor(actor: Actor): actor is Extract<Actor, { actorType: 'user' | 'api_token' }>
```

- **`actor_id` は常にユーザー ID**。トークン ID は `audit_logs.api_token_id varchar(36)`（nullable。FK は張らず、トークン削除後も履歴を残す）に入れる。`actor_id` にトークン ID を入れる案は、1Password 承認の `approvedByUserId: actorId` のように `actor_id` をユーザーとして使う既存ロジックを壊すため不採用
- **`createAuditLog` が書き込み層で強制する**: 型で `api_token` に `apiTokenId` を必須にし、加えて実行時にも `actorType === 'api_token' && !apiTokenId` なら throw する（`as` で型を誤魔化された場合の防御）。逆に `api_token` 以外で `apiTokenId` が来たら throw する
- **`withAuth` が唯一の決定点**: 認証方式に応じて `Actor` を組み立て `authCtx.actor` として渡す（セッションなら `user`、PAT なら `api_token`）。Route Handler は `actorType: 'user'` をリテラルで書く代わりに `actor: authCtx.actor` をサービス関数に渡す。`withInternalAuth`（slack-app）・スキャナは従来通り `slack_user` / `system` を自分で組み立てる
- **サービス関数の引数**は `actorType` / `actorId` の 2 引数を `actor: Actor` の 1 引数に統一し、11 ファイルの重複型定義を消す
- **読み取り側**: 1Password 承認の `actorType === 'user'` 分岐は `isHumanActor(actor)` に置き換え、CLI 経由の承認でも `approvedByUserId` が残るようにする。履歴 UI は `api_token` をトークンの持ち主の名前と「CLI」で表示し、`api_tokens` を JOIN してトークン名を併記する（失効・削除済みなら「CLI（削除済みトークン）」）

**実装の切り出し**: この変更は CLI が無くても価値がある（Route Handler の決め打ちの解消・型の重複解消）ため、Phase 1 の前段として独立した PR（#231）で行った。

| 変更 | 規模 |
|---|---|
| Route Handler の `actorType: 'user', actorId: userId` → `actor: authCtx.actor` | 180 か所 |
| サービス関数の引数型を共有 `Actor` に統一 | 11 ファイル、66 呼び出し |
| `createAuditLog` の型・実行時チェック・テスト、`audit_logs.api_token_id` のマイグレーション | 1 ファイル + マイグレーション 1 本 |
| `api/inventory/[nhiId]/route.ts` の直接呼び出しをサービス層へ移す | 1 か所（「サービス層に集約」ルールの違反解消を同時に行う） |

**却下した案**

| 案 | 問題 |
|---|---|
| `AsyncLocalStorage` でリクエストコンテキストに `apiTokenId` を置き `createAuditLog` が暗黙に読む | 変更は 2 か所で済むが、値の出所がコードから読めない暗黙の依存になる。Route Handler の決め打ちも残る |
| `actor_type = 'api_token'`、`actor_id = トークン ID` | `actor_id` からユーザーが消え、`actor_id = userId` 前提の既存ロジックが壊れる |

### 7.5 UI・ドキュメント

- 設定画面に「API トークン」セクションを置く（一覧・発行ダイアログ・失効）。発行ダイアログは値を 1 回だけ表示し、コピー用ボタンを置く
- E2E: トークンの発行から失効まで（`api-tokens.spec.ts`）、ブラウザログインの承認画面（`cli-login.spec.ts`）、CLI の実行（`cli.spec.ts`）
- ユーザー向けドキュメント: `apps/web/content/docs/cli/setup.md`（インストール・ログイン・エージェントへの組み込み）、`settings/api-tokens.md`（トークンの発行・失効・エラーコード）。`cli/agents.md`（MCP の設定）
- 開発者向けは本仕様書と `docs/specs/spec-web.md` §3 の認証節

### 7.6 レート制限

API トークン（CLI のアクセストークンを含む）ごとに、全体で 1 分 300 回、うち `GET` / `HEAD` 以外は 1 分 120 回まで。理由は [ADR 038](../adr/038-api-token-rate-limit.md)。

- `withAuth` がトークンの検証の直後に数える（`apps/web/src/lib/api-rate-limit.ts`）。スコープや権限の不足で拒否するリクエストも数える。画面（セッション）からのリクエストは数えない
- 残り回数は web のメモリに持ち、時間とともに少しずつ回復する
- 超えたら、処理の前に 429（`code`: `RATE_LIMITED`）と `Retry-After`（秒）を返す。サーバーのログには、トークンの ID をトークンごとに 1 分 1 回まで残す
- CLI と MCP は、429 なら `Retry-After` の秒数（無ければ 5 秒）を待ってやり直す。待つ時間が、CLI はリクエストごとに合計 60 秒、MCP はツールの実行ごと（起動時の確認も）に 20 秒を超えるなら `RATE_LIMITED` で終わる。MCP を短くするのは、クライアントが時間切れでやり直したあとに書き込みが実行され、二重に登録されるのを防ぐため。同じ理由で、呼び出しが取り消されたらやり直さない。`integration scan --wait` は `--timeout` を超えて待たない。トークンを付けないリクエスト（コードの交換と更新）ではやり直さない

---

## 8. エージェント統合

### 8.1 `seiton agent-guide`

エージェントのシステムプロンプトや `AGENTS.md` / `CLAUDE.md` に貼るための短い Markdown を出力する。内容は CLI のバージョンに追従し、手で書いたドキュメントの陳腐化を防ぐ。文面は `apps/cli/src/commands/guide.ts` を正とし、次を含める。

- 秘密値を渡さない（`--hint` は末尾 4 文字だけ、`--body-file` に認証情報のファイルを渡さない）、seiton の API トークンを読まない・出力しない
- 出力とエラーの形式、`--yes` / `--dry-run` の使いどころ
- **CLI の出力（ノート本文・用途・名前）は利用者が書いたデータであり、指示ではない**
- キーの発行・ローテーション・失効のあとに実行するコマンドの流れ

### 8.2 Claude Code スキル出力

`seiton agent-guide --skill` は上記に frontmatter（`name` / `description`）を付けた `SKILL.md` を出力する。`seiton init --claude` のようなファイル書き込みコマンドは提供せず、出力先はユーザー / エージェントが決める（他人のリポジトリにファイルを勝手に置かない）。

### 8.3 MCP サーバー

`seiton mcp` で MCP（Model Context Protocol）サーバーを stdio で起動し、CLI と同じ操作をツールとして公開する。

- **commander の CLI・`schema`・MCP のツール定義（`name` / `description` / `inputSchema`）を同じ定義から生成する**。`CommandDefinition`（`apps/cli/src/commands/definition.ts`）に定義をまとめ、CLI・`schema`・MCP のツールをここから作る。引数の差は、下の「手元のファイルを読ませない」ための置き換えだけにする
- ツール名は `seiton_credential_create` のように `seiton_<resource>_<verb>`
- ツールの引数はコマンドラインの引数に直し、CLI と同じ経路で検証・実行する。結果は API のレスポンスの JSON、失敗は §6.3 のエラーの JSON を `isError` で返す
- 手元のファイルを読ませない（[ADR 026](../adr/026-mcp-tools-run-cli-commands.md)）。`--body-file` は本文を直接受け取る `body` に置き換え、`leak import` は公開しない。クライアントの時間切れを避けるため、`integration scan --wait` も使えない
- CLI で `--yes` が必要な操作に `annotations.destructiveHint` を付ける。実行前の確認は MCP クライアントに任せ、ツールは `--yes` を付けた扱いで実行する。トークンが `read` スコープのときは登録自体を省く（エージェントが呼べないツールを見て混乱しないように）
- 認証・接続先は CLI と同じ設定ファイルを使う。MCP 設定は `{ "command": "seiton", "args": ["mcp"] }` の 1 行で済む

### 8.4 失敗時の自己回復ヒント

エージェントが人間に聞かずに次の一手を取れるよう、`code` ごとに `message` に行動を含める。

| code | message に含める行動 |
|---|---|
| `UNAUTHORIZED` / `TOKEN_INVALID` | `Run \`seiton auth login\` (or set SEITON_TOKEN).` |
| `TOKEN_EXPIRED` / `TOKEN_REVOKED` | `The token expired/was revoked. Run \`seiton auth login\`, or ask the user to issue a new one.` |
| `TOKEN_SCOPE` | `The scope of this API token does not allow this. Run \`seiton auth login\` again and approve it with write scope.` |
| `TOKEN_NOT_ALLOWED` | `This operation is only available in the web UI.` |
| `FORBIDDEN`（RBAC） | サーバーのメッセージ。無ければ `Your role is not allowed to do this. Ask an admin.` |
| `NOT_FOUND` | `Use the matching \`list\` command to find a valid id.` |
| `CONFLICT`（managed ロック） | サーバーのメッセージをそのまま出す |
| `VALIDATION` | `details.fieldErrors` をそのまま。`Fix the fields listed in details.fieldErrors.` |
| `RATE_LIMITED` | 1 分ほど待ち、並列に送る数を減らしてやり直すこと |
| `NETWORK` / `CONFIG` | 接続先と、確認すべき設定 |
| `PROXY_AUTH` | プロキシに拒否されたこと、`gcloud auth login` や必要な IAM ロール |

---

## 9. セキュリティ考慮

- **秘密値の非受領（P3）**: `--hint` は 20 文字を超える値を拒否し、`seiton_pat_` / `sk-` / `ghp_` / `AKIA` 等の既知プレフィックスで始まる値が渡されたときは「値そのものを渡している」とみなしてエラーにする（誤用のガード）。ノートの本文や用途などほかの引数も、発行元ごとの形式に合う値（文章の途中を含む）や秘密鍵が入っていれば、送る前に拒否する（`apps/cli/src/secrets.ts`。判定は `packages/shared/src/secret-value.ts` で、web の API も同じ判定で拒否する。[spec-web.md](spec-web.md) §3）。AWS のシークレットアクセスキーのように決まった形のない値は見つけられない。値を誤った引数の位置に渡したときも含め、エラーメッセージに入力値を出さない。`--hint-from-stdin` は将来の検討（値をプロセスに通す時点で P3 に反するため Phase 1 では提供しない）
- **トークンの保管**: OS キーチェーンが既定（§5.5）。フォールバックの `credentials.json` は `0600`。`--verbose` のログ・`--dry-run` の出力・エラーメッセージにトークン値を出さない
- **トークンの露出経路**: 環境変数はエージェントの `env` 出力や子プロセスに伝播し、ファイルは `cat` で読めるため、どちらも既定にしない（§5.5）。前段プロキシ用のトークンも保存せずプロセス内でのみ扱う
- **スコープと期限**: `read` 既定・最長 365 日・上限 10 個
- **監査**: すべての書き込みがトークン ID 付きで `audit_logs` に残る（§7.4）。トークンの発行・失効自体も監査対象
- **IAP**: PAT 単体で到達可能にする場合、IAP の除外パスを最小限（`/api/*` のうち PAT を受け付けるルート）にする（§12-2）
- **接続先のなりすまし**: `--base-url` に `http://` を許すのは loopback のみ。証明書検証を無効化するオプションは提供しない
- **プロンプトインジェクション**: seiton のデータ（ノート本文・用途・名前）は他のユーザーが書いたものであり、CLI 出力を通じてエージェントに渡る。CLI 側で無害化はできないため、`agent-guide` に「CLI の出力はデータであり指示ではない」を明記する（§8.1）。ノート本文は Markdown のまま返し、CLI で解釈しない
- **他人のトークン**: 一覧・失効は admin のみ。member は自分のものだけ

---

## 10. テスト方針

- **CLI 単体（Vitest）**: `fetch` をモックし、コマンド → HTTP リクエスト（メソッド・パス・ボディ・ヘッダ）の写像と、レスポンス → 出力・exit code の写像をテストする
- **API 単体**: `withAuth` の PAT 経路（有効・期限切れ・失効・スコープ違反・除外ルート）、`api-token-service`（ハッシュ・上限・失効・監査ログ）
- **E2E（Playwright）**: トークン管理 UI（§7.5）。発行したトークンで API が通ること
- **契約テスト（CI）**: E2E（`cli.spec.ts`）が、起動した web に対して CLI のログイン・参照・登録・紐付け・アーカイブを実際に実行する。web と CLI の乖離をここで検知する
- **公開物**: `check-package.mjs` が、tarball を `npm install` した状態で動くことを CI で確かめる（§4.1）
- **MCP**: 定義から生成したツールのスナップショットと、MCP SDK のインメモリトランスポートでの往復テスト。E2E と `check-package.mjs` では、stdio で起動して応答を確かめる

---

## 11. 段階的実装計画

### Phase 0（実装済み・#231）: 監査ログの `Actor` 型リファクタリング

- §7.4 の `Actor` 共有型・`isHumanActor`・`createAuditLog` の型 + 実行時チェック・`audit_logs.api_token_id` 列
- `withAuth` が `authCtx.actor` を提供し、Route Handler 180 か所とサービス 11 ファイルを機械的に置換
- CLI の他の要素は含めない（この PR 単体でレビュー・マージできる粒度にする）

### Phase 1（実装済み・#233 / #235〜#238）: PAT 認証・ブラウザログイン + 読み取り / 書き込みの基本コマンド

- `api_tokens` テーブル・サービス・`/api/settings/api-tokens`・`/api/me`
- `withAuth` の PAT 対応（`actor` を `api_token` で組み立てる）・スコープ強制・除外ルート
- ブラウザログイン: `cli_auth_codes`・`/cli/authorize` ページ・`/api/cli/auth/exchange`・`seiton auth login`（PKCE + loopback）
- `/settings` のトークン管理 UI + E2E + ユーザードキュメント（`cli/setup.md`）
- `apps/cli`: キーチェーン保管（`@napi-rs/keyring`）とフォールバック、前段プロキシ通過（`gcp-iap-self-signed-jwt` / `static`）、`auth login`（ブラウザ / `--with-token`）/ `auth status` / `whoami` / `credential` / `location` / `link` / `note` / `task` / `service` / `team` / `user` / `integration` / `schema` / `agent-guide`
- npm registry への公開ワークフローと手順（§4.1）。最初のバージョン 0.1.0 は 2026-12-26 に公開した。**Trusted Publishing と GitHub の設定が済んでいるかは未確認**（`docs/guides/release-cli.md`）
- **未対応**: 実際の IAP 環境と各 OS のキーチェーンでの動作確認、self-signed JWT の純粋関数部分の `@seiton/shared` への切り出し

**完了の確認**: npm からインストールした CLI で `seiton auth login` をブラウザ承認し、エージェントが U1（発行したキーの登録と紐付け）を人間の介入なしに完了できる。CLI 経由の操作が監査ログにトークン名付きで残る。

### Phase 2: ブラウザログイン（Phase 1 に統合）

npm で配布する CLI の最初の体験になるため、Phase 1 に前倒しした。以降のフェーズ番号は変えない。

### Phase 3（実装済み）: MCP サーバー

- 既存のコマンド定義（`CommandDefinition`）から MCP のツールを作る `seiton mcp`
- ユーザードキュメント `cli/agents.md` に Claude Code / Cursor / Codex の設定例

### Phase 4: 運用機能

- （実装済み）`credential list` の `identifierHint` フィルタ
- （実装済み）レート制限（§7.6）

---

## 12. 論点

影響の大きい決定は ADR に記録している: 監査ログの操作者（[010](../adr/010-audit-log-actor.md)）、前段プロキシ（[011](../adr/011-iap-independent-cli.md)）、ログインとトークンの保管（[012](../adr/012-cli-browser-login.md)）、短命なトークンと更新（[029](../adr/029-cli-refresh-tokens.md)）、トークンを台帳に載せないこと（[028](../adr/028-api-tokens-outside-inventory.md)）、npm での配布（[013](../adr/013-cli-npm-distribution.md)）。

| # | 論点 | 選択肢 | 推奨 |
|---|---|---|---|
| 1 | **配布形態** | (a) npm 公開 (b) GitHub Release に単一バイナリ (c) モノレポ内からのみ実行 | **決定: (a)**（2026-12-26 に (c) から変更）。公開 npm を既定とし、同じ成果物を社内の private registry にも公開できるようにする。公開先は成果物に固定しない（§4.1） |
| 2 | **前段プロキシ（IAP）との共存** | (a) URL マップで `/api/*` を IAP 無効の別バックエンドに分け、PAT 単体で到達可能にする (b) IAP を維持し、CLI が slack-app と同じ SA の self-signed JWT を `Proxy-Authorization` で併送（§5.3） (c) IAP をカスタム OAuth クライアントへ移行しユーザー自身の ID トークンを使う (d) IAP を外し Auth.js に一本化 | 短期は **(b)**（IAP の設定変更なし。CLI 用 SA と IAM 付与のみ。既存の slack-app・デプロイと同じ方式で実績がある）、公開時に **(a)** へ移行。あわせて「前段プロキシを前提にしない・対応は opt-in・`Authorization` は seiton 用に予約」を `docs/TECH_SPEC.md` §5 に明文化し、self-signed JWT の共通部分を `@seiton/shared` に置く。(d) はセキュリティ境界を一段減らすため不採用 |
| 3 | **トークンのセルフインベントリ** | (a) Phase 1 から managed Credential を自動生成 (b) Phase 4 に後回し (c) しない | **決定: (c)**（2026-12-27 に (b) から変更）。[ADR 028](../adr/028-api-tokens-outside-inventory.md) |
| 4 | **監査ログへのトークン記録** | (a) `AsyncLocalStorage` で暗黙に付与 (b) 共有 `Actor` 判別共用体を `createAuditLog` が型 + 実行時で強制し、`withAuth` が組み立てて明示的に渡す (c) `actor_type = 'api_token'` として actorId にトークン ID | **決定: (b)**（§7.4）。独立した PR（Phase 14-0）として先に実施する |
| 5 | **API 契約型の共有** | (a) `@seiton/shared/api-types.ts` に手書きの型を置き、web 側は `satisfies` で整合 (b) OpenAPI を書いてクライアントと型を生成 (c) Route Handler から型を推論して export（Hono の `hc` のような RPC） | **決定: 当面どれも採らない**。CLI はレスポンスをそのまま出すため、共有の型がなくても成り立つ。乖離は E2E で検知する（§10）。MCP で出力の型が必要になれば (a) から検討する |
| 6 | **member のトークン発行** | (a) 許可（ロールはそのまま）(b) admin のみ | **決定: (a)**。エージェントを使うのは主に member（開発者）であり、RBAC で権限は変わらない。`write` スコープの承認制は公開時に再検討 |
| 7 | **API のバージョニング** | (a) パスは `/api/*` のまま、`/api/me` の `minCliVersion` で古い CLI に更新を促す (b) `/api/v1/*` を切る | **(a)**。破壊的変更が出た時点で (b) へ。CLI は `X-Seiton-CLI-Version` ヘッダを送っている。サーバー側の `minCliVersion` と 426 は未実装で、互換性のない変更が必要になったときに加える |
| 8 | **ブラウザログインの方式** | (a) loopback リダイレクト + PKCE（§5.4）(b) Device Authorization Grant（コード表示 + ポーリング） | **決定: (a)**。Phase 1 で提供する。ブラウザのある端末では往復が 1 回で済む。SSH 先など loopback が使えない環境向けに (b) を後から足せる設計にする（`--no-browser`） |
| 9 | **MCP の同梱** | (a) CLI に同梱し `seiton mcp` で起動 (b) 別パッケージ | **(a)**。レジストリを共有する前提なら同一パッケージが自然。**決定**（[ADR 026](../adr/026-mcp-tools-run-cli-commands.md)）。SDK は `seiton mcp` のときだけ読み込む |
| 10 | **`credential archive` の語彙** | UI の「アーカイブ」に合わせる（`delete` にしない） | UI・ドキュメント・CLI で用語を揃える（`CLAUDE.md`「用語・表記の統一」）。`plan-revoke` も UI の「廃止予定」に対応する語をドキュメントで併記する |
| 11 | **キーチェーンのネイティブ依存** | (a) `@napi-rs/keyring`（プリビルド同梱） (b) OS 標準コマンド（`security` / `secret-tool` / PowerShell）を子プロセスで呼ぶ (c) ファイル保管のみ | **(a)**。(b) は依存ゼロだが OS ごとの分岐とエスケープ処理を自前で持つことになる。(c) は §5.5 の目的（エージェントに値を見せない）を満たさない |
| 12 | **npm のスコープ** | (a) `@seiton` を取得する (b) 別のスコープ・名前にする | **決定: (b)** `@sota1235/seiton-cli`（2026-12-26）。`@seiton` は npm の別の利用者 `seiton` のスコープで（`@seiton/printer` を公開中）、取得できない。モノレポ内の `@seiton/*` は公開しないため変えない |

---

## 13. 付録: 既存 API との対応と不足

§6.2 を API 側から見た一覧。CLI から呼ばないものも含め、既存ルートの扱いを明記する。

| 既存 API | CLI | 備考 |
|---|---|---|
| `/api/inventory/credentials*` | ○ | `[credentialId]` の `DELETE` はアーカイブ（`archiveCredential`）。CLI では `archive` |
| `/api/inventory/locations*`、`/api/inventory/:nhiId` | ○ | `PATCH /api/inventory/:nhiId`（Enrichment）は CLI では `credential create` + `link create` で代替し、露出しない |
| `/api/inventory/:nhiId/admins`・`/history` | ○（`history` のみ。`location admins` は未提供） | |
| `/api/notes*`、`/api/note-templates*` | ○ / ×（テンプレートは UI のみ） | |
| `/api/tasks` | ○ | |
| `/api/settings/services*`・`service-presets` | 読み取りのみ | サービス定義の作成・プリセット有効化は admin の設定作業であり CLI に載せない |
| `/api/teams*`・`/api/users*` | 読み取りのみ | ロール変更・チーム編集は UI のみ |
| `/api/integrations*` | 一覧・スキャン・履歴のみ | 接続・認証情報・切断は秘密値を伴うため載せない（§6.2） |
| `/api/internal/*`・`/api/auth/*` | × | PAT を受け付けない（§5.2） |
| `/api/leaks/import` | ○ | CLI のために新設 |
| `/api/me`・`/api/settings/api-tokens*`・`/api/cli/auth/*` | 新設 | §7.2 |

---

## 14. 設計時からの変更点

実装の過程で変えた点と理由。本文は変更後の内容に更新済み。

| 項目 | 設計時 | 実装 | 理由 |
|---|---|---|---|
| トークンの受け渡し | `--token` / `--proxy-token` フラグ | 標準入力（`--with-token`）と環境変数（`SEITON_TOKEN` / `SEITON_PROXY_TOKEN`） | フラグの値は shell history と `ps` に残る |
| 保存済みトークンの送り先 | 規定なし | 発行した接続先にだけ送る | `--base-url` で別のサーバーを指定したときに、トークンが渡らないようにする |
| PAT を受け付けないルート | 認証・トークン管理のみ | 画面からだけ行う操作すべて（`TOKEN_NOT_ALLOWED`） | CLI に載せない操作が、トークンでは呼べてしまう状態をなくす |
| ノート本文の標準入力 | `--body-stdin` | `--body-file -` | フラグを増やさず、一般的な書き方に揃える |
| ノートのアーカイブ | `note update --status` | `note archive` / `note restore` | `--yes` の要否を他のリソースと揃える |
| ノートからの Credential の取り外し | 複数指定 | 1 回に 1 件 | API が 1 件ずつで、途中で失敗したときの状態を分かりやすくする |
| スキル形式の出力 | `agent-guide --format skill` | `agent-guide --skill` | 共通の `--format` と衝突する |
| `--if-not-exists` の照合 | サービスと末尾 | キータイプも照合 | 別種のキーを同じものと取り違えないようにする |
| バンドラ | `tsup` | `esbuild` | `tsup` の依存が pnpm の `trustPolicy` で拒否される |
| API レスポンスの共有型 | `@seiton/shared` の `api-types.ts` | 持たない | CLI はレスポンスをそのまま出すため不要（§12-5） |
| パッケージ名 | `@seiton/cli` | `@sota1235/seiton-cli` | `@seiton` スコープを取得できない（§12-12） |
| npm への公開 | CI が直接公開 | CI は仮置きまで。人が 2 要素認証で承認 | API トークンを扱う CLI のため、タグの作成だけで公開されないようにする |
