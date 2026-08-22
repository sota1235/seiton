# 検討書: Google Cloud 連携のキーレス化

> ステータス: **検討（Draft）** — 実装未着手。方式の比較と推奨案をまとめた探索ドキュメント
> 最終更新: 2026-08-22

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

WIF は「Google Cloud **外**のワークロードを外部 IdP のトークンで Google に連合させる」仕組みであり、scanner がすでに Google Cloud 上で動く本件では顧客側連携の手段としては不要。将来 scanner を GCP 外で動かす場合に、seiton 実行環境 → seiton の GCP プロジェクトの認証手段として意味を持つ（顧客側の手順は案 B のまま変わらない）。本検討ではスコープ外とする。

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

### 実装変更点

| 対象 | 変更 |
|---|---|
| `packages/credentials-db/src/types.ts` | `GCPCredentialPayload` を判別可能な形に拡張: `authMethod: 'service_account_key' \| 'impersonation'`。impersonation は `serviceAccountEmail` を持ちキーを持たない。既存レコードは `authMethod` 欠落 = key 方式として読む（GitHub の `method: 'private_key' \| 'kms'` と同パターン） |
| `apps/web/src/lib/integration-schemas.ts` | `gcpCredentialSchema` を discriminated union 化 |
| 新規: SA プロビジョニングサービス | web から IAM API で `tenant-<id>@…` を作成・削除。web の実行 SA に `roles/iam.serviceAccountCreator`（seiton-agents プロジェクト限定）が必要。切断時は SA を**無効化**（即時削除ではなく猶予を置く。誤切断からの復旧と、削除済み SA 名の 30 日再利用不可制約への対処） |
| `jobs/scanner/src/gcp-clients.ts` | `createGCPClients` を `{ authMethod, serviceAccountKeyJson?, serviceAccountEmail? }` 受け取りに変更。impersonation 時は `google-auth-library` の `Impersonated` クライアント（source = ADC、targetPrincipal = テナント SA、scope は現行と同じ `cloud-platform`）を構築し、gax 系クライアント / `@googleapis/*` に `auth` として渡す。**ローカル開発でも開発者の gcloud ADC にテナント SA への Token Creator があればそのまま動く**ため、AWS の `SCANNER_AWS_CREDENTIAL_SOURCE` のような環境変数分岐は不要 |
| `apps/web/src/lib/managed-inventory.ts` | impersonation 接続ではセルフインベントリの対象が「預かったキー」から「テナント SA（キーレス）」に変わる。Credential タイプの扱いを要検討（§6） |
| `credential-forms.tsx` + `apps/web/content/docs/integrations/google-cloud.md` | 方式選択 UI とキーレス手順の書き起こし。ドキュメント更新は CLAUDE.md の対応表ルールに従い同一 PR で行う |
| Terraform（`sota1235_terraform`） | seiton-agents 用プロジェクト（またはフォルダ）、scanner 実行 SA への Token Creator 付与、web 実行 SA への SA 作成権限付与。**Token Creator はプロジェクト全体ではなくテナント SA 群のみに効くよう、専用プロジェクトに隔離する**（seiton 内部の他 SA まで impersonate 可能になる事故を防ぐ） |

### スキャンフロー（scanner）の変更は最小

`gcp.ts` は `readGCPCredential()` の戻り値を `createGCPClients()` に渡す部分だけが変わり、fetch 層（`gcp-fetch.ts`）以降は無変更。認証方式ごとの単体テストは `gcp-clients` 層に追加する（クラスモックは通常 function コンストラクタで行う既存規約に従う）。

## 5. セキュリティ・運用上の考慮

- **confused deputy**: テナント SA が信頼のスコープを画するため構造的に防止される。ただし「テナント SA の使い回し」を防ぐため、SA とテナントの対応は DB で厳格に 1:1 管理し、スキャン時に credential の organization_id とテナント SA の対応を必ず検証する
- **トークン寿命**: impersonation で得るアクセストークンは既定 1 時間・自動更新はクライアントが再取得で行う。長命の秘密が生成されない
- **剥奪**: 顧客側は IAM からロールを外すだけ。seiton 側はテナント SA の無効化で全アクセスを即時停止できる（キー方式ではキーの削除を顧客に依頼する必要があった）
- **監査ログ**: 顧客側の Data Access ログにはテナント SA が主体として現れ、テナント SA 名から seiton 経由と識別できる。seiton 側では `generateAccessToken` の呼び出しが seiton プロジェクトの監査ログに残り、二重に追跡できる
- **ドメイン制限共有（DRS）の制約**: 顧客組織が `constraints/iam.allowedPolicyMemberDomains` を強制している場合、seiton の SA（外部プリンシパル）へのロール付与がポリシーで拒否される。顧客に seiton の Google Workspace カスタマー ID を許可リストへ追加してもらう手順がドキュメントに必要。**これを許容できない顧客のために、キー方式は当面フォールバックとして残す**
- **SA クォータ**: サービスアカウントはプロジェクトあたり既定 100 個。テナント数がこれに近づく場合はクォータ引き上げ申請、またはエージェント用プロジェクトのシャーディングで対応する（プロビジョニングサービスに最初からプロジェクト ID を含む設計にしておく）

## 6. 未決事項

1. **セルフインベントリの表現** — キーレス接続で自動登録する Credential の種別。「キーを持たないサービスアカウント」を第一級の NHI として表現するか（リスク評価上は「キーなし = 低リスク」を明示できると製品メッセージとして強い）
2. **切断時のテナント SA の扱い** — 無効化のみで残す期間、完全削除のタイミング、再接続時の再利用ポリシー
3. **既存キー接続の移行導線** — 接続編集画面から「キーレスに移行」ボタンを出すか、移行後に旧キーの削除を促す UI（インベントリの棚卸しアクションとして出せると製品として一貫する）
4. **staging での検証手順** — terraform 側の先行整備が必要（seiton-agents プロジェクト、権限付与）。検証は staging の scanner から自組織のテスト用プロジェクトをキーレスでスキャンする形が最小
5. **案 C（顧客 SA impersonation）を将来オプションとして出すか** — 監査要件の強い顧客からの要望があれば、案 B の基盤（テナント SA）を source に顧客 SA を impersonate する 2 段構成で実現できる

## 7. 段階的な進め方（実装する場合）

1. **Phase K1**: Terraform（seiton-agents プロジェクト・IAM）+ `credentials-db` payload 拡張 + `gcp-clients` の impersonation 対応（scanner 単体で staging 検証可能な状態）
2. **Phase K2**: web の SA プロビジョニング + 接続 UI（方式選択）+ ユーザードキュメント更新 + E2E（外部 API は `page.route()` でモック）
3. **Phase K3**: セルフインベントリ対応 + 既存接続の移行導線 + キー方式の非推奨化アナウンス
