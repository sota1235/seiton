# 競合・類似プロダクト調査（Competitive Landscape）

seiton（NHI ライフサイクル管理プラットフォーム）と似た機能を持つ OSS・商用サービスを網羅的に調査した結果。

seiton の核機能を軸に整理する：

1. **GitHub / AWS / Google Cloud を横断スキャン**して API キー・サービスアカウント等の NHI を発見する
2. 発見した NHI を**棚卸し（インベントリ化）**する
3. **ポリシーエンジンでリスク評価**し、リスクの高いものを検出する
4. **Slack 連携で半自動的に棚卸し・対応フロー**を回す

> 各項目の確度を `[高]/[中]/[低]` で併記する。OSS リポジトリ・公式ドキュメント由来は `[高]`、ベンダーブログ・比較記事由来は `[中〜低]`。
> 調査日: 2026-06-07

---

## 1. NHI 専業プラットフォーム（最も直接的な競合）

seiton と思想が最も近い「NHI を発見・棚卸し・リスク評価・所有者割当する」専業ベンダー群。**すべて商用**で、Slack/オーナー通知に踏み込んでいる点が seiton と重なる。

| ツール | 対応プラットフォーム | 主要機能 | Slack/オーナー通知 | OSS/商用 |
|---|---|---|---|---|
| **Entro Security** | コード/Vault/クラウド横断 | 秘密情報スプロール発見、NHI インベントリ、ライフサイクル統制、リスク姿勢監視 | **NHI 所有者へ直接 Slack アラート**＋PR/Jira/CI で修正。Slack 内の漏洩秘密も検出 `[高]` | 商用 |
| **Astrix Security** | M365/Google Workspace/Slack/Salesforce/GitHub/GCP/AWS | SaaS NHI 発見、OAuth アプリ棚卸し、シャドー SaaS 検出、トークン露出可視化 | **Slack bot が接続ユーザーに業務正当性を質問** → seiton の `enrichment-completed` フローと酷似 `[高]` | 商用 |
| **Oasis Security** | クラウド/SaaS/オンプレ/Secret Manager | 業界最成熟のライフサイクル統制（最小権限・ローテーション・移行・廃止）、所有者/利用状況の付与 | 所有者付与は明確。Slack アクションは未確認 `[低]` | 商用 |
| **Clutch Security** | クラウド/SaaS/オンプレ | 継続的発見・相関、Zero Trust 強制、短命クレデンシャル、E2E 修正自動化 | ワークフロー自動化あり、Slack 詳細は未確認 `[低]` | 商用 |
| **Token Security** | マシン＋AI アイデンティティ | 発見、姿勢管理、ライフサイクル自動化、脅威対応 | 未確認 `[低]` | 商用 |
| **Natoma** | （中堅向け） | 所有者/依存/権限コンテキスト付き自動発見、ポリシーベースのローテーション | 未確認 `[低]` | 商用（低コスト訴求） |
| **GitGuardian** | GitHub/GitLab/Bitbucket/Azure DevOps/CI-CD/IaC/コンテナ/**Slack/Jira**、550+ 種別 | 秘密検出＋NHI 統制、ハニートークン、Vault 横断インベントリ | **Slack でインシデント全ライフサイクル＋Jira 自動チケット化**（このグループ最強）`[高]` | 商用（無料枠あり、CLI `ggshield` は MIT） |

その他の NHI ベンダー（詳細未検証・既知の競合として記録）: **P0 Security**、**Unosecur**、**Whiteswan Security**、**Corsha**、**Andromeda Security**、**Britive**。

**seiton との関係**: Entro と Astrix が「スキャン→所有者付与→Slack で半自動対応」という seiton の設計思想を商用で実証済みの最有力競合。ただし **GitHub+AWS+GCP を均等に横断スキャンする OSS は存在せず**、ここが seiton の白地。

参考: KuppingerCole Leadership Compass (NHI Management)、NHI Management Group product landscape (https://nhimg.org/products)。

---

## 2. シークレット検出・スキャン（核機能①の OSS/商用基盤）

seiton の「GitHub スキャンで API キーを発見」部分に直接対応。**ライブ検証（見つけた鍵がまだ有効か API で確認）**の有無が分水嶺。

### OSS

| ツール | ライセンス | スキャン対象 | ライブ検証 | 特徴 |
|---|---|---|---|---|
| **TruffleHog** | AGPL-3.0 | Git/GitHub/GitLab/Docker/S3/GCS/CI/Slack 等 | **あり**（700+ 検出器、定義的機能）`[高]` | 800+ 種別、検証済/未検証で分類 |
| **Kingfisher** (MongoDB) | Apache-2.0 | 18+（GitHub/GitLab/S3/GCS/Docker/**Slack/Jira/Confluence/Teams**） | **あり**＋CLI から失効も可能 `[高]` | Rust + Hyperscan、950+ ルール。Nosey Parker の fork |
| **Gitleaks** | MIT | Git リポジトリ/ファイル | なし `[高]` | regex+エントロピー。**feature-complete 凍結**（後継 Betterleaks） |
| **detect-secrets** (Yelp) | Apache-2.0 | コード/ファイル | あり（任意）`[高]` | baseline 方式で既存/新規を分離 |
| **git-secrets** (AWS) | Apache-2.0 | コミット/フック | なし `[高]` | コミット防止フック特化 |
| **Nosey Parker** (Praetorian) | Apache-2.0 | テキスト/Git 履歴 | なし（コア）`[中]` | 高速。Kingfisher の母体 |

### 商用

- **GitHub Secret Scanning / Push Protection** — Partner Program（AWS/Stripe 等へ自動通報・失効）＋有効性チェック（Team/Enterprise 限定）`[高]`
- **Semgrep Secrets** — セマンティック検出＋カスタム検証、PR コメント表示。630+ 種別 `[高]`
- **Spectral** (Check Point CloudGuard 傘下) — 2500+ ルール、IaC/CI-CD `[中]`
- **Wiz secret scanning** — 小型 LM ベース検出（CNAPP コンテキスト）`[中]`

### ライブ検証対応の早見表

- **あり**: TruffleHog, detect-secrets（任意）, Kingfisher, GitGuardian/ggshield, Semgrep Secrets, GitHub Secret Scanning（パートナーパターン）
- **なし**: Gitleaks, git-secrets, Nosey Parker（コア）
- **未確認**: Spectral, Wiz

**seiton との関係**: TruffleHog / Kingfisher を**スキャナエンジンとして内部利用**するのが現実的。seiton の差別化はエンジンそのものではなく、検出結果を**棚卸し台帳化＋リスク評価＋Slack ワークフロー**に載せる上位レイヤーにある。

---

## 3. CSPM / CIEM（核機能②③：AWS/GCP のサービスアカウント棚卸し・リスク評価）

seiton の「AWS/GCP スキャン＋ポリシーでリスク判定」部分に対応。

### OSS（インベントリ/グラフの基盤になりうる）

| ツール | クラウド | アイデンティティ分析 | ライセンス |
|---|---|---|---|
| **Cartography** (CNCF) | AWS/GCP/Azure/K8s/GitHub/Okta 等 | **IAM ユーザー/ロール/アクセスキー＋GCP IAM をグラフ化**、権限昇格クエリ同梱 | Apache-2.0 |
| **Steampipe / Powerpipe** | AWS/GCP/Azure 500+ | SQL で IAM/SA/キー直接照会、CIS ベンチマーク | OSS（AGPL/Apache） |
| **CloudQuery** | AWS/Azure/GCP 70+ | IAM/SA メタデータを DWH 同期し SQL 評価 | MPL-2.0（コア） |
| **Prowler** | AWS/Azure/GCP/K8s | CIS/NIST 等の IAM 統制（未使用鍵/ローテーション含む） | Apache-2.0 |
| **PMapper** (NCC) | **AWS のみ** | IAM 認可パス/権限昇格をシミュレート（OSS 最強の過剰権限分析） | AGPL-3.0 |
| **ScoutSuite / CloudSploit / Cloud Custodian / AirIAM** | 多クラウド | IAM 設定監査・ポリシー強制・未使用 IAM 抽出 | OSS |

### 商用 CIEM

- **Wiz** — **専用 NHI ダッシュボード**（SA/API キー/一時クレデンシャル）、休眠/過剰権限を可視化 `[高]`（seiton の NHI フレーミングに最も近い商用）
- **Orca / Tenable(旧Ermetic) / Sonrai / Microsoft Entra Permissions Management / Google SCC** — 多クラウドの過剰権限・トキシックコンビ検出。NHI ブランディングの明示度は差がある `[中〜高]`

### クラウドネイティブ（無料・プラットフォーム固定・発見/リスクのみ）

- **AWS IAM Access Analyzer（Unused Access）** — 未使用ロール/アクセスキー/権限を直接表面化 `[高]`
- **AWS Credential Report + GetAccessKeyLastUsed** — 全 IAM クレデンシャルの最終使用日 `[高]`
- **GCP Service Account Insights / Recommender** — 90 日未認証 SA、SA キー最終認証、ロール最小化推奨 `[高]`

**seiton との関係**: これらは**所有者の人間への紐付けも、人を介した承認ワークフローも持たない**。seiton が狙う「半自動・オーナー付き棚卸し」のまさに空白地帯 `[高]`。

---

## 4. クレデンシャルのライフサイクル/ガバナンス（核機能②③④の上位）

### IGA 系（オーナー割当＋ヒューマンインザループに強い）

- **Veza**（ServiceNow 傘下）— SA/API キー/ワークロード ID 全件に**オーナー＋バックアップを割当**、NHI のアクセスレビュー/認証キャンペーン（人間の棚卸しを NHI に適用）`[中]`
- **SailPoint Machine Identity Security** — マシンアカウントの分類・オーナー割当・承継計画、認証キャンペーンで approve/revoke `[中]`
- **Saviynt** — 全マシン ID に**人間オーナーのタグ付け必須**、AI リスクスコア＋自動修正 `[中]`
- **ConductorOne** — 人間 IGA は強いが NHI は手薄との指摘あり（競合ソース注意）`[中]`

### Secret Manager（ローテーションは解くが、未管理 NHI の発見/棚卸しはしない）

- **HashiCorp Vault**（動的シークレット＝短命クレデンシャル）/ **Infisical**（**MIT OSS**）/ **AWS Secrets Manager** / **Doppler** / **Akeyless**
- **CyberArk Conjur** は OSS（conjur.org）、CyberArk Secrets Manager 本体は商用

### ワークロード ID ブローカー（思想が逆：秘密を「無くす」）

- **Aembit / Corsha / P0 / Britive** — 短命トークン交換で長期秘密を排除。seiton の「既存秘密をスキャン・棚卸し」とは設計哲学が異なる `[中]`

**seiton との関係**: オーナー付与＋人を介したレビューは IGA 大手の強みだが**全て商用・高価・エンタープライズ向け**。「発見＋オーナー付与＋半自動レビューを AWS/GCP/GitHub 横断で行う OSS」は見当たらない（最大の白地）。

---

## 5. Slack 連携の半自動ワークフロー（核機能④）

| ツール | ワークフロー | Slack でのアクション | 種別 |
|---|---|---|---|
| **Entro** | NHI＋秘密修正 | オーナーへ直接アラート＋PR/Slack/Jira/CI で修正 `[高]` | NHI 専業 |
| **Astrix** | NHI 業務正当性確認 | bot が接続ユーザーに justification を質問（**seiton の enrichment ループと一致**）`[高]` | NHI 専業 |
| **GitGuardian** | 秘密漏洩修正 | Slack でインシデント全ライフサイクル＋Jira `[高]` | 秘密検出 |
| **Opal** | JIT アクセス申請 | Slack 内で承認/却下、メッセージがリアルタイム更新、期限で自動失効 `[高]` | アクセス申請 |
| **Vanta / ConductorOne** | アクセスレビュー | Slack の Approve/Deny ボタン＋ディープリンク `[高]` | コンプラ系レビュー |
| **Tines / Torq / Blink Ops** | 汎用 SOAR | Slack で承認チェックポイント＋修正アクション `[高]` | 自作前提の汎用基盤 |

**OSS は皆無**（Tines に無料 Community 版、GitGuardian に OSS CLI のみ）。「オーナー付き NHI トリアージを Slack で回す」OSS は確認できなかった `[中]`（不在の証明ではない）。

> 参考: Maya Kaczorowski "Delegating security remediation to employees via Slack"（https://mayakaczorowski.com/blogs/slacksecops）は seiton の委譲モデルと完全に一致するコンセプト記事。

---

## 6. 総括 — seiton のポジショニング

**直接競合（同思想・商用）**: Entro、Astrix、Oasis、Clutch、GitGuardian、Wiz。とくに **Entro と Astrix が seiton の「スキャン→オーナー付与→Slack 半自動対応」を最も忠実に商用実装済み**。

**seiton の差別化ポイント（調査で裏付けられた白地）**:

1. **GitHub+AWS+GCP を均等横断スキャンする OSS は存在しない** — OSS は単一領域のプリミティブ（Cartography=グラフ、TruffleHog=秘密、Access Analyzer=AWS 未使用）に分断 `[高]`
2. **「発見＋人間オーナー付与＋半自動レビュー」を統合した OSS は皆無** — これを持つのは全て商用 IGA/NHI ベンダー `[中〜高]`
3. **Slack ネイティブの半自動棚卸し**を OSS で提供する例がない `[中]`

**現実的な構成案**: スキャンエンジンは **TruffleHog / Kingfisher**（GitHub・秘密検証）＋ **AWS IAM Access Analyzer / GCP SA Insights / Cartography**（クラウド NHI）を内部利用し、seiton 自身は**棚卸し台帳 + ポリシー評価 + Slack 半自動ワークフロー**という上位レイヤーで差別化するのが、競合と重複せず白地を突く筋。

---

## 確度に関する注意

- カテゴリ 1・4・5 のベンダー機能主張はベンダー/比較ブログ由来（`[中〜低]`）。**Andromeda Security、Britive 詳細、Oasis/Clutch/Token の Slack 対応**は未検証で、導入比較に使うなら各社公式での再確認を推奨。
- カテゴリ 2・3 の OSS とクラウドネイティブ機能（Access Analyzer / GCP Insights / 各 OSS リポジトリ）は公式ソース由来で確度 `[高]`。
- 競合比較（Veza vs ConductorOne 等）はベンダーバイアスを含むため、独立ベンチマークではない点に留意。

## 主要参照ソース

- TruffleHog: https://github.com/trufflesecurity/trufflehog
- Kingfisher: https://github.com/mongodb/kingfisher
- Gitleaks: https://github.com/gitleaks/gitleaks
- detect-secrets: https://github.com/Yelp/detect-secrets
- Cartography: https://github.com/cartography-cncf/cartography
- CloudQuery: https://github.com/cloudquery/cloudquery
- Prowler: https://github.com/prowler-cloud/prowler
- PMapper: https://github.com/nccgroup/PMapper
- AWS IAM Access Analyzer: https://docs.aws.amazon.com/IAM/latest/UserGuide/access-analyzer-findings.html
- GCP Service Account Insights: https://cloud.google.com/policy-intelligence/docs/service-account-insights
- GitGuardian NHI: https://blog.gitguardian.com/nhi-security/
- Entro Security: https://entro.security/
- Astrix Slack: https://astrix.security/learn/news/astrix-integrates-with-slack/
- Wiz CIEM: https://www.wiz.io/academy/cloud-security/cloud-infrastructure-entitlement-management-ciem
- Veza NHI: https://veza.com/use-cases/non-human-identity-management/
- KuppingerCole NHI Leadership Compass: https://www.kuppingercole.com/research/lc80974/non-human-identity-management
- NHI Management Group: https://nhimg.org/products
