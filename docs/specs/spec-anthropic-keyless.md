# 設計書: Anthropic 連携のキーレス化

> ステータス: **実装済み・既定では無効**（実際の Anthropic 組織での確認が済んでいないため。有効にする手順は §8）
> 最終更新: 2026-12-27

Admin API キーを預からずに、Workload Identity Federation（WIF）で Anthropic に接続する。この方式を選んだ理由と採用しなかった案は [ADR 015](../adr/015-anthropic-workload-identity-federation.md)、土台になるテナント SA の仕組みは [spec-gcp-keyless.md](spec-gcp-keyless.md) を参照。

Anthropic の仕様は、2026-12-26 時点の公式ドキュメント（[WIF](https://platform.claude.com/docs/en/manage-claude/workload-identity-federation)、[Google Cloud での設定](https://platform.claude.com/docs/en/manage-claude/wif-providers/gcp)、[リファレンス](https://platform.claude.com/docs/en/manage-claude/wif-reference)）で確認した。トークン交換のリクエストの形は、公式 SDK（`@anthropic-ai/sdk` の `oidc-federation.ts`）に合わせた。**実際の接続はまだ試していない**（Phase A0 で確かめる）。

## 1. 対象

| 含む | 含まない |
|---|---|
| Admin API キーの代わりに使う、キーレスの接続方式 | Admin API キー方式の廃止 |
| 既存の接続をキーレスに切り替える手順 | Anthropic のサービスアカウントと WIF ルールの取り込み（§8） |

スキャンで取り込むもの（API キーとワークスペース名）は変えない。

## 2. 認証の流れ

```
scanner（実行 SA・キーなし）
  │ ① generateIdToken（audience = https://api.anthropic.com、email を含める）
  ▼
テナント SA の ID トークン（発行元は accounts.google.com）
  │ ② POST https://api.anthropic.com/v1/oauth/token（jwt-bearer）
  ▼
Anthropic の短命トークン（org:admin）
  │ ③ Authorization: Bearer
  ▼
Admin API（API キーとワークスペースの一覧）
```

- ①は `google-auth-library` の `Impersonated.fetchIdToken()` で行う。実行 SA にはテナント SA への `roles/iam.serviceAccountTokenCreator` が既にあるため、IAM の追加は要らない見込み
- ②で送るのは ID トークン、ルール ID（`fdrl_…`）、Anthropic の組織 ID（UUID）。サービスアカウント ID は任意のため送らない。ワークスペース ID も、ルールを 1 つのワークスペースに限れば省略できる
- 交換には `anthropic-beta: oauth-2025-04-20,oidc-federation-2026-04-01`、交換したトークンで Admin API を呼ぶときは `anthropic-beta: oauth-2025-04-20` を付ける。公式ドキュメントではなく SDK で確認した値
- 交換したトークンは、スキャンの間だけメモリに持ち、期限の 60 秒前に交換し直す
- ID トークンは交換のたびに取り直す。Anthropic は `jti` クレームを含む ID トークンを 1 回しか受け付けないため

## 3. 利用者の手順

Anthropic 組織の **Admin** ロールが必要。

1. seiton の接続ダイアログで **キーレス（推奨）** を選ぶ。テナント SA の**メールアドレス**と**一意の ID**（数字）が表示される
2. Claude Console の **Workload identity → Connect workload → Google Cloud** で、次の値を設定する

   | 項目 | 値 |
   |---|---|
   | 発行元（issuer） | `https://accounts.google.com` |
   | `audience` | `https://api.anthropic.com` |
   | `sub` | テナント SA の一意の ID |
   | `email` | テナント SA のメールアドレス |
   | サービスアカウントの組織ロール | `admin` |
   | OAuth スコープ | `org:admin` |
   | トークンの有効期間 | 600 秒 |
   | ワークスペース | 1 つに限る |

   サービスアカウントは seiton 専用に新しく作ってもらう。ほかの用途のものを `admin` に上げると、その用途の権限まで強くなるおそれがあるため

3. Anthropic の組織 ID とルール ID を seiton に入力して作成する
4. スキャンを実行し、接続できたことを確かめる

`sub` と `email` は両方とも完全一致で指定してもらう。Google の `sub` には決まった接頭辞がなく、`*` を使うと無関係のサービスアカウントまで受け入れるため、ユーザードキュメントで警告する。

## 4. 実装

| 対象 | 内容 |
|---|---|
| `packages/db` の `gcp_tenant_service_accounts` | テナント SA の一意の ID を持つ `unique_id`（`varchar(30)`、NULL 可）を足す。IAM API の応答から保存し、既存の行は次に接続ダイアログを開いたときに埋める |
| `packages/credentials-db/src/types.ts` | `AnthropicCredentialPayload` を `authMethod: 'admin_api_key' \| 'workload_identity'` で分ける。`authMethod` のない既存レコードは `admin_api_key` として読む。キーレスは `serviceAccountEmail`・`anthropicOrganizationId`・`federationRuleId` を持つ |
| `packages/credentials-db/src/public-config.ts` | キーレスの場合、認証方式と上の 3 つの値を画面表示用に公開する |
| `apps/web/src/lib/integration-schemas.ts`・`credential-normalization.ts` | 認証方式ごとに入力を検証する。`serviceAccountEmail` は入力から受け取らず、セッションの組織から決める |
| `apps/web/src/lib/gcp-tenant-provisioning.ts`・テナント SA の発行 API | `uniqueId` を返す。取得できなくても発行は成功させる（Google Cloud の接続には要らないため）。Anthropic の接続フォームは、`uniqueId` がなければ再試行を案内する |
| `apps/web/src/app/api/integrations/[id]/route.ts` | テナント SA を無効化する条件（§5） |
| `apps/web/src/lib/managed-inventory.ts` | キーレスの場合は管理 Credential を作らない。Google Cloud と同じく `phantom-only` で解除する |
| `jobs/scanner/src/anthropic-auth.ts`（新規） | ID トークンの取得、交換、期限が近いときの再交換 |
| `jobs/scanner/src/anthropic-fetch.ts` | `adminApiKey` の代わりに認証ヘッダを作る関数を受け取り、`x-api-key` と `Authorization: Bearer` を切り替える |
| `jobs/scanner/src/anthropic.ts` | 交換の前に `isTenantServiceAccountOwnedBy` で所有者を確かめ、違えばスキャンを失敗させる |
| 接続フォーム | `credential-forms.tsx`。ルールに設定する値は、すべてフォームの中に表示する |

Anthropic の SDK は使わず、今の `fetch` の層に足す。呼ぶのは一覧の取得とトークンの交換だけで、ページングとエラー処理は既にあるため。

キーレスを選べるのは、web の環境変数で `ANTHROPIC_KEYLESS_ENABLED=true` と `GCP_AGENTS_PROJECT_ID` の両方を設定した環境だけ。それ以外では認証方式の選択を出さず、API でも 503 で拒否する。scanner はこの設定を見ないため、有効にした後で外しても、作成済みの接続のスキャンは続く。

## 5. テナント SA の無効化

同じテナント SA を Google Cloud と Anthropic で共用するため、片方を切断しただけで無効化すると、もう片方のスキャンも止まる。

- テナント SA を使う接続が、Google Cloud と Anthropic の両方で 0 件になったときだけ無効化する
- 判定するのは、Google Cloud かキーレスの Anthropic を切断したとき、Anthropic をキーレスから Admin API Key に切り替えたとき、キーレスの Anthropic の認証情報を削除したとき
- 認証情報だけを削除した接続は、切断するまで「使っている接続」に数える（止める側ではなく、残す側に倒す）
- ほかの接続が残っていればテナント SA は有効なままで、無効化したあとも次の接続で有効に戻る。アクセスを完全に断つには、利用者が Claude Console でルールをアーカイブする必要があるため、切断ダイアログで案内する
- 認証方式は、アプリ DB の `integrations.config` に表示用として保存している値で見分ける。Anthropic は `workload_identity` の接続だけを数え、値がない既存の接続は Admin API キー方式とみなす。Google Cloud は今と同じく、方式を問わず数える
- `config` の更新だけが失敗すると、キーレスに切り替えた接続を数え漏らし、テナント SA を誤って無効化することがある。その場合も、接続ダイアログでキーレスを選び直せば有効に戻る

## 6. セキュリティ

- **他社の環境へのアクセス（confused deputy）**: 他社の組織 ID とルール ID を登録しても、ルールが受け入れるのはその会社のテナント SA だけなので、交換が失敗する。scanner 側でも所有者を確かめる
- **権限の強さ**: `org:admin` は Admin API の全権限で、読み取り専用にはできない。seiton は一覧の取得だけに使う。接続フォームとユーザードキュメントで、Admin API キーと同じ強さの権限を渡すことを明記する
- **トークンの扱い**: ID トークンと交換後のトークンは保存せず、ログにも出さない。交換の失敗を記録するときは、ステータスとエラー種別だけにする
- **接続の停止**: 利用者はルールをアーカイブすれば、新しい交換を止められる。発行済みのトークンは最長で有効期間（推奨 600 秒）まで残る可能性がある
- **影響範囲の広がり**: テナント SA を借りられる主体は、Google Cloud と Anthropic の両方に入れる。テナント SA のトークンを発行できる権限は、今と同じく scanner の実行 SA だけに付ける

## 7. 失敗したとき

交換の失敗は、原因にかかわらず同じ 401（`Authentication failed`）で返る。詳しい理由は、利用者が Claude Console の認証履歴で確認する。

| 起きること | スキャンログに出す案内 |
|---|---|
| ID トークンを取得できない | seiton 側の設定の問題なので、運用者に連絡する |
| 交換が 400 | 組織 ID とルール ID の形式を確かめる |
| 交換が 401 | Claude Console の Workload identity → 認証履歴で理由を確かめる。記録がなければ、組織 ID とルール ID の打ち間違いを疑う（知らないルール ID は履歴に残らない）。記録があれば、ワークスペースが 1 つに限られているか、`sub`・`email`・`audience` の一致と、ルールがアーカイブされていないかを見る |
| 交換は成功し、Admin API が 403 | ルールのスコープが `org:admin` か、サービスアカウントのロールが `admin` かを確かめる |

## 8. 進め方

Anthropic のテスト環境をすぐに用意できないため、実際の環境での確認（Phase A0）より先に実装した。確認が済むまでは、`ANTHROPIC_KEYLESS_ENABLED` を設定しない。

1. ✅ **Phase A1: 接続とスキャン** — §4 の変更と、単体テスト・E2E テスト
2. **Phase A0: 実際の環境で確かめる** — staging で `ANTHROPIC_KEYLESS_ENABLED=true` を設定し、テスト用の Anthropic 組織で §3 の手順どおりに接続して、次を確認する
   - 実行 SA からテナント SA の ID トークンを取得できる
   - その ID トークンを交換できる。Google の ID トークンの有効期間は約 1 時間で、Anthropic の既定の上限（1 時間）を超えないことも見る
   - 交換したトークンで、API キーとワークスペースの一覧を取得でき、Admin API キーのときと同じ結果になる
   - Claude Console の画面の項目名が、接続フォームの表示と一致する
   - ルールをアーカイブするとスキャンが 401 で失敗し、§7 の案内が出る
3. **公開** — §10 の下書きをユーザードキュメントに反映する PR を先にマージし、そのデプロイのあとに本番の環境変数を設定する。切断ダイアログでキーレスの Claude のときに隠しているドキュメントへのリンクも、この PR で出す
4. **Phase A2: 切り替えの案内** — Admin API キーで接続中の利用者に、認証情報の更新画面からキーレスへ切り替えてもらう。切り替えても、預かっていたキーは Anthropic 側で有効なまま残る。seiton では通常の Credential としてインベントリに残し、削除を促す
5. **Phase A3: 取り込む対象を増やす（任意）** — サービスアカウントと WIF のルールを取り込む。どちらもキーを持たないため、Credential として表せるかを先に決める必要がある（[spec-gcp-keyless.md §7](spec-gcp-keyless.md) の未決事項と同じ）

## 9. 未決事項

1. **テナント SA の台帳の名前** — `gcp_tenant_service_accounts` は Google Cloud 専用に見える。改名はマイグレーションの影響が大きいため、まずはコメントで補う
2. **AWS で動かす場合** — scanner を AWS に移しても、テナント SA を借りられれば利用者の手順は変わらない見込み（[spec-gcp-keyless.md §6](spec-gcp-keyless.md)）。ID トークンの取得は別途確認が必要

## 10. ユーザードキュメントの下書き

有効にするまで画面に出ない機能のため、`apps/web/content/docs/` にはまだ書かない。

### `integrations/anthropic.md`

「利用できない環境」の次に「認証方式を選ぶ」を足し、今の手順 1・2 は「Admin API Key で接続する」にまとめる。

> ## 認証方式を選ぶ
>
> - **キーレス（推奨）** — seiton のサービスアカウントを受け入れるルールを Claude Console に作って接続します。キーを作成・保管する必要がありません
> - **Admin API Key** — Claude Console で発行した Admin API Key を預けます
>
> どちらの方式でも、seiton に渡す権限の強さは同じです。Admin API には読み取り専用の権限がないためです。seiton は一覧の取得にだけ使います。
>
> ## キーレスで接続する
>
> Anthropic 組織の **Admin** ロールが必要です。
>
> 1. seiton の **Integrations** 画面を開き、「利用可能なインテグレーション」の Claude で **接続する** をクリックします
> 2. **認証方式** で **キーレス（推奨）** を選びます。ルールに設定する値が表示されます
> 3. 別のタブで [Claude Console](https://console.anthropic.com/) を開き、**Workload identity → Connect workload → Google Cloud** で、表示された値のルールを作成します
> 4. seiton の画面に戻り、Anthropic の組織の **Organization ID** と、作成したルールの **ルール ID** を入力して **接続する** をクリックします
> 5. インテグレーションの詳細ページで **スキャン実行** をクリックし、接続できたことを確かめます
>
> サービスアカウントは seiton 専用に新しく作成し、ほかの用途のものを使い回さないでください。
>
> **sub** と **email** は、必ず両方とも完全一致で指定してください。`*` を使うと、無関係のサービスアカウントまで受け入れます。

「トラブルシューティング」に、§7 の表の 4 つの場合を足す。

### `integrations/disconnect.md`

- 冒頭の「AWS と、キーレスで接続した Google Cloud は例外です」に、キーレスで接続した Claude を加える
- Google Cloud のキーレスの「組織の Google Cloud 接続がすべてなくなった時点で」を、「このサービスアカウントを使う接続（Google Cloud と、キーレスの Claude）がすべてなくなった時点で」に直す
- 「Claude の場合」をキーレスと Admin API Key に分け、キーレスには次を書く

> seiton にキーを預けていないため、失効すべき鍵はありません。アクセスを完全に断つには、Claude Console の **Workload identity** で、seiton 用に作成したルールをアーカイブします。
