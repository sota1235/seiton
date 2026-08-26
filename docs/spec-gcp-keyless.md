# 検討書: Google Cloud 連携のキーレス化

> ステータス: **Phase K2（接続 UI・SA プロビジョニング）実装済み** — 方式は案 B で確定。セルフインベントリ対応・移行導線（K3 以降）は未着手
> 最終更新: 2026-08-25

## 1. 背景と動機

現在の Google Cloud 連携は、ユーザーが作成した**サービスアカウントキー JSON を seiton に預ける**方式である（手順: `apps/web/content/docs/integrations/google-cloud.md`）。キーは credentials DB に暗号化保存され、スキャン時に復号してクライアントを構築する。

この方式には構造的な問題がある。

1. **NHI 管理プロダクトが長命キーを増やしている** — seiton は「サービスアカウントキーのような長命クレデンシャルを棚卸しし、減らす」ためのプロダクトなのに、接続のためにまさにそのキーを 1 本増やしている。セルフインベントリ（`docs/spec-integration-credential-self-management.md`）で「預かったキーも管理対象」とはしているが、キー自体を無くせるならその方が本質的な解決である
2. **キー作成が組織ポリシーで禁止されている顧客に導入できない** — Google Cloud は新規組織に対して secure-by-default の組織ポリシーを適用しており、`constraints/iam.disableServiceAccountKeyCreation` が有効な組織では**サービスアカウントキーがそもそも作成できない**。セキュリティ意識の高い組織（= seiton のターゲット層）ほどこの制約を敷いており、現方式は導入の障壁になる
3. **漏洩・ローテーションの負債** — 預かったキーは失効期限がなく、漏洩時の影響が大きい。ローテーションはユーザーの手作業に依存する

一方で、**scanner は Cloud Run Jobs、つまり Google Cloud 上で動いている**（`docs/spec-jobs.md`、インフラは `sota1235_terraform` リポジトリ）。実行環境自体が Google の ID 基盤に乗っているため、GCP 連携こそキーを一切使わずに認証できる位置にある。実際、AWS 連携ではすでに「メタデータサーバから実行サービスアカウントの OIDC トークンを取得し AssumeRole する」キーレス経路が実装済みであり（`jobs/scanner/src/aws-credentials.ts` の `SCANNER_AWS_CREDENTIAL_SOURCE=gcp-oidc`）、本検討はその GCP 版に相当する。

## 2. 現状の実装（変更対象の整理）

| レイヤ | 現状 |
|---|---|
| 入力フォーム | `apps/web/src/app/(dashboard)/integrations/components/credential-forms.tsx` — サービスアカウントキー JSON の貼り付け + Organization ID / Project ID |
| バリデーション | `apps/web/src/lib/integration-schemas.ts` の `gcpCredentialSchema`（`serviceAccountKeyJson: z.string().min(1)`） |
| 保存 | `packages/credentials-db` — `GCPCredentialPayload { type: 'gcp', serviceAccountKeyJson, organizationId, projectId }` を AES 暗号化して保存 |
| セルフインベントリ | `apps/web/src/lib/managed-inventory.ts` — 預かったキーを Credential / Location / Note として自動登録 |
| スキャン | `jobs/scanner/src/gcp.ts` が credentials DB からキーを読み、`gcp-clients.ts` の `createGCPClients(serviceAccountKeyJson)` で各 SDK クライアントを構築 |

認証の入口は `createGCPClients()` に集約されており、ここが差し替えポイントになる。

## 3. 方式の選択肢

### 案 A: 共有スキャナ SA への直接ロール付与

seiton の scanner 実行サービスアカウント（例: `seiton-scanner@<seiton-project>.iam.gserviceaccount.com`）を顧客がそのまま自組織の IAM に追加し、閲覧系ロールを付与する。顧客側の SA 作成もキーも不要で、手順は最短。

**致命的な問題: confused deputy。** 全テナントが同一の SA を信頼するため、テナント B が「テナント A の Organization ID / Project ID」を自分のインテグレーションとして登録すると、seiton は（A が付与済みの権限で）A の環境をスキャンして B に見せてしまう。AWS の ExternalId に相当する仕組みが GCP の直接付与には存在しないため、登録された org / project が本当にそのテナントの所有物であることを seiton 側で検証する手段がない。**単独では採用不可。**

### 案 B: テナントごとの seiton 管理 SA + 直接ロール付与（推奨）

seiton が**テナント（organization）ごとに専用のサービスアカウントを seiton 側のプロジェクトに自動プロビジョニング**し（例: `tenant-<短縮ID>@seiton-agents.iam.gserviceaccount.com`）、顧客はその SA に対して閲覧系ロールを付与する。scanner は自身の実行 SA からテナント SA を impersonate（IAM Credentials API の `generateAccessToken`）してスキャンする。

- 顧客側の作業は「表示された SA メールアドレスに、現行ドキュメントと同じ 3〜4 ロールを付与する」だけ。SA 作成もキー作成も不要
- 信頼の対象がテナント固有なので、**confused deputy が構造的に発生しない**（テナント B が A の org ID を登録しても、B 用 SA には A が何も付与していないためスキャンは失敗する）
- キーはどこにも存在しない。剥奪は顧客側の IAM からロールを外すだけで即時に効く
- Datadog・Wiz 等の GCP インテグレーションが近年移行した方式と同型で、顧客側の受容性も実績がある

### 案 C: 顧客側 SA + Token Creator 付与（impersonation）

顧客が現行どおり自組織に SA を作成しロールを付与するが、キーは作らず、その SA に対して seiton 側プリンシパルへ `roles/iam.serviceAccountTokenCreator` を付与する。seiton は顧客 SA を impersonate する。

- 保存する「クレデンシャル」が SA のメールアドレス（非機密）だけになる
- スキャンが顧客所有の SA として実行されるため、顧客の監査ログ上の主体が自組織の SA になる（組織によってはガバナンス上好まれる）
- ただし seiton 側プリンシパルが全テナント共有だと**案 A と同じ confused deputy が発生する**（テナント B が A の SA メールを登録できてしまう）。安全にするにはテナント固有プリンシパルが必要で、結局案 B の仕組みの上に顧客側 SA 作成という追加手順が乗る形になる

### 案 D: Workload Identity Federation（WIF）

WIF は「Google Cloud **外**のワークロードを外部 IdP のトークンで Google に連合させる」仕組みであり、scanner がすでに Google Cloud 上で動く本件では顧客側連携の手段としては不要。将来 scanner を GCP 外で動かす場合に、seiton 実行環境 → seiton の GCP プロジェクトの認証手段として意味を持つ（顧客側の手順は案 B のまま変わらない）。将来の AWS デプロイに備えた設計と作業リストは §6 を参照。

### 比較表

| | 案 A: 共有 SA 直接付与 | **案 B: テナント別 SA（推奨）** | 案 C: 顧客 SA impersonation |
|---|---|---|---|
| 顧客の手順 | 最短（ロール付与のみ） | 短い（ロール付与のみ） | 現行並み（SA 作成 + 2 種の付与） |
| キーの有無 | なし | なし | なし |
| confused deputy | **防げない** | 構造的に防止 | テナント固有プリンシパルが別途必要 |
| seiton 側の追加インフラ | なし | SA プロビジョニング + クォータ管理 | （安全にするなら B と同じ） |
| 剥奪の即時性 | 即時 | 即時 | 即時 |
| 顧客監査ログの主体 | seiton の SA | seiton のテナント SA | 顧客自身の SA |

**推奨: 案 B。** 案 C は顧客の監査要件が強い場合のオプションとして将来追加できる（認証コードは同じ impersonation 実装を共有できる）。

## 4. 推奨案（案 B)の設計スケッチ

### 認証フロー

```
Cloud Run Jobs (scanner)
  └─ 実行 SA: seiton-scanner@…  ← キーなし（メタデータサーバの ADC）
       │ iamcredentials.generateAccessToken
       │   （実行 SA に roles/iam.serviceAccountTokenCreator を
       │     テナント SA 群に対してのみ付与）
       ▼
  tenant-<id>@seiton-agents.iam.gserviceaccount.com  ← キーなし
       │ 顧客が org / project の IAM で閲覧ロールを付与
       ▼
  顧客の Google Cloud（Secret Manager / IAM / API Keys / Resource Manager）
```

顧客に付与してもらうロールは現行ドキュメントと同一（`roles/iam.serviceAccountViewer`・`roles/secretmanager.viewer`・`roles/serviceusage.apiKeysViewer`、組織スキャン時は `roles/browser`）。変わるのは「付与先が自作 SA ではなく seiton 提示の SA になる」ことと「キー作成手順（現 §4）が丸ごと消える」ことだけ。

### 接続フロー（web）

1. Integrations 画面で Google Cloud の「接続する」→ 認証方式で **キーレス（推奨）** を選択
2. web がテナント専用 SA をプロビジョニング（既存なら再利用）し、メールアドレスを表示（コピー用ボタン付き）
3. ユーザーが自組織 / プロジェクトの IAM でロールを付与し、Organization ID または Project ID を入力して作成
4. 接続直後の初回スキャン（または「接続テスト」）で権限不足を検出し、既存のエラーレポート機構（`scanner-error.ts` / `diagnose-gcp.ts`）で表示する

### エージェントプロジェクトと IAM の器（Terraform）

テナント追加時の IAM 操作をゼロにするため、Terraform では**テナントごとのリソースを一切管理せず**、以下の静的な「器」だけを用意する（staging は `sota1235_terraform` の `terraform/google/seiton-staging/` に実装済み）。

1. **エージェント専用プロジェクト**（`seiton-agents-staging`）— テナント SA だけを収容する
2. **scanner 実行 SA への `roles/iam.serviceAccountTokenCreator` をプロジェクトレベルで付与** — SA 個別ではなくプロジェクトレベルなので、K2 で web が新しいテナント SA を作った瞬間から impersonate 可能になり、テナント追加に IAM 変更が不要。テナント SA しか置かないプロジェクトに隔離しているからこそ安全に広く付与できる（seiton 内部 SA への impersonation 事故を防ぐ）
3. **web 実行 SA への `roles/iam.serviceAccountAdmin`（同プロジェクト限定）** — K2 のテナント SA ライフサイクル管理用（作成・無効化・削除。`serviceAccountCreator` では無効化・削除ができない）

テナント SA の作成自体は K2 で web の接続フローが行う。「テナントを足す = ユーザーが接続ボタンを押す」だけで完結し、運用者の手動作業も Terraform 変更も発生しない。Terraform 管理の SA は K1 検証用の `tenant-test` のみ。

### 実装変更点

| 状態 | 対象 | 変更 |
|---|---|---|
| ✅ K1 | `packages/credentials-db/src/types.ts` | `GCPCredentialPayload` を判別可能な形に拡張: `authMethod: 'service_account_key' \| 'impersonation'`。impersonation は `serviceAccountEmail` を持ちキーを持たない。既存レコードは `authMethod` 欠落 = key 方式として読む（GitHub の `method: 'private_key' \| 'kms'` と同パターン） |
| ✅ K1 | `packages/credentials-db/src/public-config.ts` | impersonation 時はテナント SA のメールアドレス（非秘密）を `clientEmail` として表示用 config に公開 |
| ✅ K1 | `packages/shared/src/gcp-service-account-email.ts` | SA メールアドレスの検証・正規化（`normalizeGCPServiceAccountEmail`）。K2 の入力バリデーションでも共用する |
| ✅ K1 | `jobs/scanner/src/gcp-source-auth.ts`（新規） | source credentials（第 1 ホップ）の解決。ADC に委ねることでデプロイ先非依存（§「デプロイ先の可搬性」） |
| ✅ K1 | `jobs/scanner/src/gcp-clients.ts` | `createGCPClients` を `GCPAuthConfig`（判別可能ユニオン）受け取りに変更。impersonation 時は `google-auth-library` の `Impersonated` クライアント（source = ADC、targetPrincipal = テナント SA、scope は現行と同じ `cloud-platform`）を構築し、全クライアントに `auth` として渡す。**ローカル開発でも開発者の gcloud ADC にテナント SA への Token Creator があればそのまま動く**ため、AWS の `SCANNER_AWS_CREDENTIAL_SOURCE` のような環境変数分岐は不要 |
| ✅ K2 | `apps/web/src/lib/integration-schemas.ts` | `gcpCredentialSchema` を認証方式（`authMethod`）× スキャン範囲（`scope`）の 4 通りに展開した。従来の「`organizationId` / `projectId` のどちらか一方を埋める」暗黙のルールを型で表現している |
| ✅ K2 | `apps/web/src/lib/gcp-tenant-provisioning.ts`（新規）/ `packages/db` の `gcp_tenant_service_accounts` | web から IAM API で `tenant-<組織 ID>@…` を冪等に作成・無効化する。台帳テーブルが「どの組織がどの SA を使ってよいか」の唯一の情報源。切断時は組織の GCP 接続が 0 件になった場合のみ**無効化**する（削除しないのは、削除済み SA 名が 30 日間再利用できず誤切断から復旧できなくなるため） |
| ✅ K2 | スキャン時のテナント SA 検証（`isTenantServiceAccountOwnedBy`） | **§5 の confused deputy 対策の要**: 台帳と credential の `serviceAccountEmail` を突き合わせ、不一致ならスキャンを失敗させる。検証は認証クライアントの構築より前に行う。加えて接続 API 側では SA メールを**入力から受け取らずセッションの組織から解決する**ため、そもそも他テナントの SA を登録できない |
| ✅ K2 | `credential-forms.tsx` + `apps/web/content/docs/integrations/google-cloud.md` / `disconnect.md` | 認証方式のラジオ、テナント SA の表示・コピー、付与ロールの案内、スキャン範囲のラジオ。ユーザードキュメントも両方式の手順に書き直した |
| ✅ staging | Terraform（`sota1235_terraform`） | エージェント専用プロジェクト + IAM の器（前節参照）+ K1 検証用 `tenant-test` SA。production は seiton-production 分離時に同構成で追加する |
| K3 | `apps/web/src/lib/managed-inventory.ts` | impersonation 接続ではセルフインベントリの対象が「預かったキー」から「テナント SA（キーレス）」に変わる。Credential タイプの扱いを要検討（§7） |

### スキャンフロー（scanner）の変更は最小

`gcp.ts` は `readGCPCredential()` の戻り値を `createGCPClients()` に渡す部分だけが変わり、fetch 層（`gcp-fetch.ts`）以降は無変更。認証方式ごとの単体テストは `gcp-clients` 層に追加する（クラスモックは通常 function コンストラクタで行う既存規約に従う）。

## 5. セキュリティ・運用上の考慮

- **confused deputy**: テナント SA が信頼のスコープを画するため構造的に防止される。ただし「テナント SA の使い回し」を防ぐため、SA とテナントの対応は DB で厳格に 1:1 管理し、スキャン時に credential の organization_id とテナント SA の対応を必ず検証する
- **トークン寿命**: impersonation で得るアクセストークンは既定 1 時間・自動更新はクライアントが再取得で行う。長命の秘密が生成されない
- **剥奪**: 顧客側は IAM からロールを外すだけ。seiton 側はテナント SA の無効化で全アクセスを即時停止できる（キー方式ではキーの削除を顧客に依頼する必要があった）
- **監査ログ**: 顧客側の Data Access ログにはテナント SA が主体として現れ、テナント SA 名から seiton 経由と識別できる。seiton 側では `generateAccessToken` の呼び出しが seiton プロジェクトの監査ログに残り、二重に追跡できる
- **ドメイン制限共有（DRS）の制約**: 顧客組織が `constraints/iam.allowedPolicyMemberDomains` を強制している場合、seiton の SA（外部プリンシパル）へのロール付与がポリシーで拒否される。顧客に seiton の Google Workspace カスタマー ID を許可リストへ追加してもらう手順がドキュメントに必要。**これを許容できない顧客のために、キー方式は当面フォールバックとして残す**
- **SA クォータ**: サービスアカウントはプロジェクトあたり既定 100 個。テナント数がこれに近づく場合はクォータ引き上げ申請、またはエージェント用プロジェクトのシャーディングで対応する（プロビジョニングサービスに最初からプロジェクト ID を含む設計にしておく）

## 6. デプロイ先の可搬性（将来の AWS デプロイ両対応）

**現状は Google Cloud（Cloud Run）デプロイ前提で進めるが、将来 seiton を AWS にデプロイする選択肢を残す。** そのために、認証フローを 2 つのホップに分離して実装している。

- **第 1 ホップ**（scanner 自身の身元証明）: `jobs/scanner/src/gcp-source-auth.ts` に隔離。ADC（Application Default Credentials）に委ねるため、実行環境ごとの分岐コードを持たない
- **第 2 ホップ**（テナント SA の impersonation）と顧客側の手順: デプロイ先に**一切依存しない**。顧客は常に「テナント SA のメールアドレスにロールを付与する」だけ

### AWS デプロイ時に必要になる作業（将来タスク）

アプリコードの変更は不要の見込み。以下はすべてインフラ・設定作業。

1. **Workload Identity Federation（WIF）の構成** — seiton の GCP プロジェクトに Workload Identity Pool + AWS プロバイダを作成し、scanner の AWS 実行ロールを信頼させる（Terraform）。テナント SA への `roles/iam.serviceAccountTokenCreator` の付与先プリンシパルを、Cloud Run 実行 SA から WIF のプリンシパルに変更（または追加）する
2. **credential configuration の配布** — WIF が生成する credential configuration ファイル（JSON、非秘密）をコンテナに含め、`GOOGLE_APPLICATION_CREDENTIALS` で指す。ADC がこれを解決するため `gcp-source-auth.ts` は無変更で動く
3. **AWS 連携の source credentials 切り替え** — AWS 上では scanner がネイティブの実行ロールを持つため、`SCANNER_AWS_CREDENTIAL_SOURCE=gcp-oidc`（GCP メタデータサーバ経由の特別経路）を**外す**だけで SDK のデフォルト認証チェーンが機能する（`jobs/scanner/src/aws-credentials.ts` は既にこの前提の設計）
4. **検証** — staging 相当の AWS 環境から、キーレス GCP スキャンとキーレス AWS スキャンの両方が通ることを確認する

この作業に着手する際は本セクションをタスクリストとして使い、完了後にステータスを更新すること。

## 7. 未決事項

1. **セルフインベントリの表現** — 「キーを持たないサービスアカウント」を第一級の NHI として表現するか（リスク評価上は「キーなし = 低リスク」を明示できると製品メッセージとして強い）。**K2 時点の暫定挙動**: impersonation 接続では管理 Credential を作らない（預かるキーが存在しないため）。残っていた管理レコードは `deleteCredential: 'phantom-only'` で解除する — キー方式から切り替えた実在キーのレコード（identifier_hint あり）は通常 Credential 化して棚卸しに残し、キーレス接続で誤登録された実体のないレコード（hint なし）のみ削除する
2. ~~**切断時のテナント SA の扱い**~~ — **K2 で決定**: 組織の GCP 接続が 0 件になった時点で無効化し、完全削除はしない。再接続時は同じ SA を有効化して再利用するため、顧客側で付与した IAM ロールを残しておけば再設定が不要になる（削除すると 30 日間は同名で再作成できず、誤切断から復旧できない）
3. **既存キー接続の移行導線** — 接続編集画面から「キーレスに移行」ボタンを出すか、移行後に旧キーの削除を促す UI（インベントリの棚卸しアクションとして出せると製品として一貫する）
4. **staging での検証手順** — terraform 側の先行整備が必要（seiton-agents プロジェクト、権限付与）。検証は staging の scanner から自組織のテスト用プロジェクトをキーレスでスキャンする形が最小
5. **案 C（顧客 SA impersonation）を将来オプションとして出すか** — 監査要件の強い顧客からの要望があれば、案 B の基盤（テナント SA）を source に顧客 SA を impersonate する 2 段構成で実現できる
6. **`GCP_AGENTS_PROJECT_ID` の変更（エージェントプロジェクトの移行）** — 台帳（`gcp_tenant_service_accounts`）は組織につき 1 行のため、変更後に接続ダイアログを開くと新プロジェクトの SA で行が上書きされ、旧メールを保持する既存接続のスキャンは所有権検証で全滅する。移行時は既存のキーレス接続の認証情報を保存し直す（新 SA を埋め直す）運用が必要。移行手順の整備は未着手
7. **切断時の SA 無効化が失敗したときのリカバリ** — 無効化（IAM `:disable`）は切断を失敗させないため fire-and-forget で、失敗しても台帳は active のまま残り、再試行・突合の仕組みはない（ユーザードキュメントは「自動的に無効化される」と案内している）。失敗はサーバーログにのみ出る。定期的な突合ジョブか、失敗時の管理者向け警告が必要になったら検討する。なお緩和策として、無効化に失敗して GCP 側が有効なまま残っても、台帳が disabled であればスキャン時の所有権検証（`isTenantServiceAccountOwnedBy`）が拒否する。逆向きのズレ（GCP 側だけ無効）は次回のプロビジョニング（接続ダイアログでキーレスを選ぶ）が enable を毎回呼ぶことで自己修復される

## 8. 段階的な進め方

1. **Phase K1 ✅（実装済み）**: `credentials-db` payload 拡張 + `gcp-clients` / `gcp-source-auth` の impersonation 対応 + SA メール検証（shared）。credentials DB に impersonation レコードを直接投入すれば scanner 単体で検証できる状態
   - **staging 検証手順**: ① Terraform（エージェントプロジェクト・検証用 `tenant-test` SA・IAM の器）を apply → ② 対象ブランチを staging にデプロイ → ③ `jobs/migration/src/register-gcp-impersonation.ts`（migration ジョブの引数上書きで実行。手順はスクリプト冒頭のコメント参照）で credential を投入 → ④ Integrations 画面からスキャン実行し、Secret Manager / SA キー / API キーが検出されることとスキャンログを確認
2. **Phase K2 ✅（実装済み）**: Terraform（seiton-agents プロジェクト・IAM）+ web の SA プロビジョニング + 接続 UI（方式選択）+ ユーザードキュメント更新 + E2E
   - web の Cloud Run サービスに `GCP_AGENTS_PROJECT_ID`（例: `seiton-agents-staging`）を設定する必要がある。未設定の環境ではキーレス方式が選べず、キー方式のみで動作する
3. **Phase K3**: セルフインベントリ対応 + 既存接続の移行導線 + キー方式の非推奨化アナウンス
4. **Phase K4（時期未定・任意）**: AWS デプロイ両対応（§6 のタスクリストを消化する）
