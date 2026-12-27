import type { ScanSummaryItem, UserRole } from '@seiton/shared'
import { DEMO_USER } from '@seiton/shared/demo'
import { LOCATION_TYPE_KEYS, type LocationTypeKey } from '../../location-type-keys'

/**
 * 公開デモのデータ（docs/specs/spec-demo.md §4）。架空の EC サイト運営会社「サンプルストア」の台帳。
 *
 * - 日付は「何日前か」で書く。期限切れなどのタスクは現在日時から導出されるため、固定の日付だと時間とともに崩れる
 * - Task 画面のすべての種別が 1 件以上出るようにする（e2e-demo/demo.spec.ts が確かめる）
 * - 実在の組織やアカウントを指しうる URL は入れない。メールアドレスは example.com、AWS のアカウント ID は 123456789012 を使う
 */

export type DemoUser = { id: string; name: string; email: string; role: UserRole }

export const DEMO_USERS = [
  DEMO_USER,
  { id: 'demo-user-sato', name: '佐藤 葵', email: 'aoi.sato@example.com', role: 'admin' },
  { id: 'demo-user-suzuki', name: '鈴木 蓮', email: 'ren.suzuki@example.com', role: 'member' },
  { id: 'demo-user-takahashi', name: '高橋 凛', email: 'rin.takahashi@example.com', role: 'member' },
  { id: 'demo-user-tanaka', name: '田中 湊', email: 'minato.tanaka@example.com', role: 'member' },
  { id: 'demo-user-ito', name: '伊藤 紬', email: 'tsumugi.ito@example.com', role: 'member' },
] as const satisfies readonly DemoUser[]

export type DemoUserId = (typeof DEMO_USERS)[number]['id']

export type DemoTeam = { id: string; name: string; description: string; members: DemoUserId[] }

export const DEMO_TEAMS = [
  {
    id: 'demo-team-platform',
    name: 'プラットフォーム',
    description: 'クラウド基盤と CI/CD の運用',
    members: ['demo-user-demo', 'demo-user-sato', 'demo-user-suzuki'],
  },
  {
    id: 'demo-team-payment',
    name: '決済',
    description: '決済と請求のシステム',
    members: ['demo-user-takahashi', 'demo-user-suzuki'],
  },
  {
    id: 'demo-team-data',
    name: 'データ分析',
    description: 'データ基盤と AI の活用',
    members: ['demo-user-tanaka'],
  },
  {
    id: 'demo-team-support',
    name: 'カスタマーサポート',
    description: '問い合わせ対応のツール',
    members: ['demo-user-ito'],
  },
] as const satisfies readonly DemoTeam[]

export type DemoTeamId = (typeof DEMO_TEAMS)[number]['id']

/** 有効にするサービス。名前は service-presets-catalog.ts のもの */
export const DEMO_SERVICES = [
  'GitHub',
  'Google Cloud',
  'AWS',
  'Cloudflare',
  'Claude',
  'Slack',
  'Stripe',
  'SendGrid',
  'Datadog',
  'Zendesk',
] as const

export type DemoServiceName = (typeof DEMO_SERVICES)[number]

export type DemoScanLog = {
  hoursAgo: number
  durationSeconds: number
  status: 'success' | 'partial' | 'failed'
  trigger: 'scheduled' | 'manual'
  summary: ScanSummaryItem[]
  errorMessage?: string
  entries: { level: 'info' | 'warn' | 'error'; message: string }[]
}

export type DemoIntegration = {
  id: string
  type: 'github' | 'gcp' | 'aws' | 'cloudflare' | 'anthropic'
  status: 'active' | 'disconnected'
  displayName: string
  /** 画面に表示する公開の設定（credentials-db の PUBLIC_INTEGRATION_CONFIG_KEYS） */
  config: Record<string, string | number | null>
  createdDaysAgo: number
  scanLogs: DemoScanLog[]
}

const scheduled = (
  daysAgo: number,
  summary: ScanSummaryItem[],
  serviceName: string,
): DemoScanLog => ({
  hoursAgo: daysAgo * 24 + 5,
  durationSeconds: 40 + daysAgo * 3,
  status: 'success',
  trigger: 'scheduled',
  summary,
  entries: [
    { level: 'info', message: `${serviceName} インテグレーションのスキャンを開始しました` },
    { level: 'info', message: 'スキャンが完了しました' },
  ],
})

export const DEMO_INTEGRATIONS = [
  {
    id: 'demo-int-github',
    type: 'github',
    status: 'active',
    displayName: 'GitHub（sample-store）',
    config: { appId: '100001', installationId: 200001 },
    createdDaysAgo: 210,
    scanLogs: [0, 1, 2, 3].map((daysAgo) =>
      scheduled(
        daysAgo,
        [
          { resource: 'github_secrets', found: 8, created: daysAgo === 2 ? 1 : 0, updated: daysAgo === 2 ? 7 : 8, deleted: 0 },
          { resource: 'github_deploy_keys', found: 2, credentialsCreated: 0 },
        ],
        'GitHub',
      ),
    ),
  },
  {
    id: 'demo-int-gcp',
    type: 'gcp',
    status: 'active',
    displayName: 'Google Cloud（本番）',
    config: {
      gcpAuthMethod: 'impersonation',
      clientEmail: 'seiton-scan@sample-store-seiton.iam.gserviceaccount.com',
      clientId: null,
      projectId: 'sample-store-prod',
      gcpOrganizationId: null,
    },
    createdDaysAgo: 200,
    scanLogs: [
      {
        hoursAgo: 5,
        durationSeconds: 58,
        status: 'partial',
        trigger: 'scheduled',
        summary: [
          { resource: 'gcp_secrets', found: 3, created: 0, updated: 3, deleted: 0 },
          { resource: 'gcp_service_account_keys', found: 2, credentialsCreated: 0, credentialsUpdated: 2 },
        ],
        errorMessage: 'API キーの一覧を取得できませんでした（権限が不足しています）',
        entries: [
          { level: 'info', message: 'Google Cloud インテグレーションのスキャンを開始しました' },
          { level: 'warn', message: 'API キーの一覧を取得できませんでした（権限が不足しています）' },
          { level: 'info', message: 'スキャンが完了しました' },
        ],
      },
      ...[1, 2].map((daysAgo) =>
        scheduled(
          daysAgo,
          [
            { resource: 'gcp_secrets', found: 3, created: 0, updated: 3, deleted: 0 },
            { resource: 'gcp_service_account_keys', found: 2, credentialsCreated: 0, credentialsUpdated: 2 },
            { resource: 'gcp_api_keys', found: 1, credentialsCreated: 0, credentialsUpdated: 1 },
          ],
          'Google Cloud',
        ),
      ),
    ],
  },
  {
    id: 'demo-int-aws',
    type: 'aws',
    status: 'active',
    displayName: 'AWS（本番）',
    config: { roleArn: 'arn:aws:iam::123456789012:role/seiton-scan', region: 'ap-northeast-1' },
    createdDaysAgo: 180,
    scanLogs: [0, 1, 2].map((daysAgo) =>
      scheduled(
        daysAgo,
        [
          { resource: 'aws_secrets', found: 2, created: 0, updated: 2, deleted: 0 },
          { resource: 'aws_access_keys', found: 4, credentialsCreated: 0, credentialsUpdated: 4 },
        ],
        'AWS',
      ),
    ),
  },
  {
    id: 'demo-int-cloudflare',
    type: 'cloudflare',
    status: 'active',
    displayName: 'Cloudflare',
    config: { cloudflareAccountId: '00000000000000000000000000000000' },
    createdDaysAgo: 120,
    scanLogs: [
      {
        hoursAgo: 5,
        durationSeconds: 4,
        status: 'failed',
        trigger: 'scheduled',
        summary: [],
        errorMessage: 'Cloudflare API トークンが無効か、期限が切れています',
        entries: [
          { level: 'info', message: 'Cloudflare インテグレーションのスキャンを開始しました' },
          { level: 'error', message: 'スキャンが失敗しました: Cloudflare API トークンが無効か、期限が切れています' },
        ],
      },
      scheduled(
        1,
        [
          { resource: 'cloudflare_workers_secrets', found: 1, created: 0, updated: 1, deleted: 0 },
          { resource: 'cloudflare_account_api_tokens', found: 1, credentialsCreated: 0, credentialsUpdated: 1 },
        ],
        'Cloudflare',
      ),
    ],
  },
  {
    id: 'demo-int-anthropic',
    type: 'anthropic',
    status: 'active',
    displayName: 'Claude',
    config: {},
    createdDaysAgo: 90,
    scanLogs: [0, 1, 2].map((daysAgo) =>
      scheduled(
        daysAgo,
        [{ resource: 'anthropic_api_keys', found: 2, credentialsCreated: 0, credentialsUpdated: 2 }],
        'Claude',
      ),
    ),
  },
  {
    id: 'demo-int-aws-old',
    type: 'aws',
    status: 'disconnected',
    displayName: 'AWS（旧環境）',
    config: { roleArn: 'arn:aws:iam::123456789012:role/seiton-scan-old', region: 'us-east-1' },
    createdDaysAgo: 205,
    scanLogs: [],
  },
] as const satisfies readonly DemoIntegration[]

export type DemoIntegrationId = (typeof DEMO_INTEGRATIONS)[number]['id']

export type DemoLocation = {
  id: string
  service: DemoServiceName
  /** プリセットのタイプのキー。プリセットにタイプがないサービスでは使わない */
  type: LocationTypeKey
  identifier: string
  path: string
  note?: string
  /** スキャンで見つけた接続。省略すると手動登録 */
  integration?: DemoIntegrationId
  detectedDaysAgo: number
  archivedDaysAgo?: number
  admins?: DemoUserId[]
}

export const DEMO_LOCATIONS = [
  { id: 'demo-loc-gh-aws-key', service: 'GitHub', type: LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET, identifier: 'AWS_ACCESS_KEY_ID', path: 'sample-store/shop-api', integration: 'demo-int-github', detectedDaysAgo: 200 },
  { id: 'demo-loc-gh-stripe', service: 'GitHub', type: LOCATION_TYPE_KEYS.GITHUB_ENV_SECRET, identifier: 'STRIPE_SECRET_KEY', path: 'sample-store/shop-api/production', integration: 'demo-int-github', detectedDaysAgo: 200 },
  { id: 'demo-loc-gh-datadog', service: 'GitHub', type: LOCATION_TYPE_KEYS.GITHUB_ORG_SECRET, identifier: 'DATADOG_API_KEY', path: 'sample-store', integration: 'demo-int-github', detectedDaysAgo: 200 },
  { id: 'demo-loc-gh-slack', service: 'GitHub', type: LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET, identifier: 'SLACK_BOT_TOKEN', path: 'sample-store/deploy-bot', integration: 'demo-int-github', detectedDaysAgo: 150 },
  { id: 'demo-loc-gh-sendgrid', service: 'GitHub', type: LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET, identifier: 'SENDGRID_API_KEY', path: 'sample-store/mail-worker', integration: 'demo-int-github', detectedDaysAgo: 190, note: '新しいキーへの差し替えを確認したら削除する' },
  { id: 'demo-loc-gh-npm', service: 'GitHub', type: LOCATION_TYPE_KEYS.GITHUB_ORG_SECRET, identifier: 'NPM_TOKEN', path: 'sample-store', integration: 'demo-int-github', detectedDaysAgo: 2, admins: ['demo-user-demo'] },
  { id: 'demo-loc-gh-sentry', service: 'GitHub', type: LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET, identifier: 'SENTRY_AUTH_TOKEN', path: 'sample-store/shop-web', integration: 'demo-int-github', detectedDaysAgo: 21 },
  { id: 'demo-loc-gh-claude', service: 'GitHub', type: LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET, identifier: 'ANTHROPIC_API_KEY', path: 'sample-store/support-ai', integration: 'demo-int-github', detectedDaysAgo: 80 },
  { id: 'demo-loc-gh-repo-infra', service: 'GitHub', type: LOCATION_TYPE_KEYS.GITHUB_REPO, identifier: 'infra', path: 'sample-store/infra', integration: 'demo-int-github', detectedDaysAgo: 200 },
  { id: 'demo-loc-gh-legacy', service: 'GitHub', type: LOCATION_TYPE_KEYS.GITHUB_REPO_SECRET, identifier: 'GCP_SA_KEY', path: 'sample-store/legacy-batch', integration: 'demo-int-github', detectedDaysAgo: 200, archivedDaysAgo: 12 },
  { id: 'demo-loc-gcp-stripe', service: 'Google Cloud', type: LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER, identifier: 'stripe-secret-key', path: 'projects/sample-store-prod/secrets/stripe-secret-key', integration: 'demo-int-gcp', detectedDaysAgo: 195 },
  { id: 'demo-loc-gcp-webhook', service: 'Google Cloud', type: LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER, identifier: 'stripe-webhook-secret', path: 'projects/sample-store-prod/secrets/stripe-webhook-secret', integration: 'demo-int-gcp', detectedDaysAgo: 195 },
  { id: 'demo-loc-gcp-claude', service: 'Google Cloud', type: LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER, identifier: 'claude-api-key', path: 'projects/sample-store-prod/secrets/claude-api-key', integration: 'demo-int-gcp', detectedDaysAgo: 85 },
  { id: 'demo-loc-aws-zendesk', service: 'AWS', type: LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER, identifier: 'prod/zendesk/api-token', path: 'arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:prod/zendesk/api-token', integration: 'demo-int-aws', detectedDaysAgo: 170 },
  { id: 'demo-loc-aws-datadog', service: 'AWS', type: LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER, identifier: 'prod/datadog/app-key', path: 'arn:aws:secretsmanager:ap-northeast-1:123456789012:secret:prod/datadog/app-key', integration: 'demo-int-aws', detectedDaysAgo: 170 },
  { id: 'demo-loc-cf-worker', service: 'Cloudflare', type: LOCATION_TYPE_KEYS.CLOUDFLARE_WORKERS_SECRET, identifier: 'CLOUDFLARE_PURGE_TOKEN', path: 'image-resizer', integration: 'demo-int-cloudflare', detectedDaysAgo: 110 },
  { id: 'demo-loc-aws-old', service: 'AWS', type: LOCATION_TYPE_KEYS.AWS_SECRETS_MANAGER, identifier: 'staging/db/password', path: 'arn:aws:secretsmanager:us-east-1:123456789012:secret:staging/db/password', integration: 'demo-int-aws-old', detectedDaysAgo: 200 },
] as const satisfies readonly DemoLocation[]

export type DemoLocationId = (typeof DEMO_LOCATIONS)[number]['id']

export type DemoNote = {
  id: string
  title: string
  description: string
  body: string
  category: 'system' | 'project' | 'team' | 'audit' | 'other'
  status?: 'active' | 'archived'
  team: DemoTeamId
  admins: DemoUserId[]
  createdDaysAgo: number
}

export const DEMO_NOTES = [
  {
    id: 'demo-note-payment',
    title: '決済システム',
    description: 'Stripe の決済と Webhook の受信に使うキー',
    category: 'system',
    team: 'demo-team-payment',
    admins: ['demo-user-takahashi'],
    createdDaysAgo: 160,
    body: `## 概要
注文の決済と返金に使う。止まると購入ができなくなる。

## 影響範囲
- shop-api（購入・返金）
- 経理の月次締め

## Revoke / ローテーション手順
1. Stripe で新しいキーを発行する
2. Secret Manager と GitHub の Environment Secret を差し替える
3. shop-api を再デプロイし、テスト購入が通ることを確かめる
4. 古いキーを失効させる`,
  },
  {
    id: 'demo-note-cicd',
    title: 'CI/CD',
    description: 'GitHub Actions からのデプロイに使うキー',
    category: 'system',
    team: 'demo-team-platform',
    admins: ['demo-user-sato', 'demo-user-demo'],
    createdDaysAgo: 158,
    body: `## 概要
GitHub Actions から AWS と Google Cloud へデプロイするためのキー。

## 今後の方針
長く使えるキーは、OIDC による一時的な認証へ順に置き換える。`,
  },
  {
    id: 'demo-note-ai',
    title: '問い合わせ対応 AI',
    description: '問い合わせの分類と返信案の作成に使うキー',
    category: 'project',
    team: 'demo-team-data',
    admins: ['demo-user-tanaka'],
    createdDaysAgo: 84,
    body: `## 概要
問い合わせの内容を分類し、返信案を作る。Claude の API と Zendesk を使う。

## 影響範囲
止まっても、担当者が手で返信できる。`,
  },
  {
    id: 'demo-note-monitoring',
    title: '監視と通知',
    description: 'Datadog と Slack の通知に使うキー',
    category: 'team',
    team: 'demo-team-platform',
    admins: ['demo-user-suzuki'],
    createdDaysAgo: 150,
    body: `## 概要
障害の検知と、Slack への通知に使う。

## 影響範囲
止まると、障害に気づくのが遅れる。`,
  },
  {
    id: 'demo-note-audit',
    title: '上期の棚卸し',
    description: '上期の監査で確認したキー',
    category: 'audit',
    status: 'archived',
    team: 'demo-team-platform',
    admins: ['demo-user-sato'],
    createdDaysAgo: 140,
    body: '上期の棚卸しは完了。使っていなかったキーはアーカイブした。',
  },
] as const satisfies readonly DemoNote[]

export type DemoNoteId = (typeof DEMO_NOTES)[number]['id']

export type DemoCredential = {
  id: string
  service: DemoServiceName
  /** プリセットのキータイプの名前 */
  keyType: string
  name: string
  purpose: string
  permission?: string
  sensitivity: 'low' | 'medium' | 'high' | 'critical'
  /** 値そのものではなく、見分けるための末尾など */
  hint: string
  owner?: DemoUserId
  team?: DemoTeamId
  createdDaysAgo: number
  rotatedDaysAgo?: number
  usedDaysAgo?: number
  rotationPeriodDays?: number
  status?: 'active' | 'archived'
  /** 発行元と状態を同期する接続。省略すると手動登録 */
  integration?: DemoIntegrationId
  /** 発行元での状態。integration があり省略した場合は、存在だけ確認できている */
  issuerStatus?: 'active' | 'inactive' | 'expired'
  issuerExpiresInDays?: number
  issuerMissingDaysAgo?: number
  /** 廃止予定にした理由 */
  revokeNote?: string
  admins?: DemoUserId[]
  notes: DemoNoteId[]
  locations: DemoLocationId[]
}

export const DEMO_CREDENTIALS: readonly DemoCredential[] = [
  // 対応の要らない Credential
  { id: 'demo-cred-stripe-live', service: 'Stripe', keyType: 'Secret Key', name: 'Stripe 本番キー', purpose: '注文の決済と返金', permission: 'すべての API への読み書き', sensitivity: 'critical', hint: 'x7Qd', team: 'demo-team-payment', createdDaysAgo: 200, rotatedDaysAgo: 20, rotationPeriodDays: 180, admins: ['demo-user-takahashi'], notes: ['demo-note-payment'], locations: ['demo-loc-gh-stripe', 'demo-loc-gcp-stripe'] },
  { id: 'demo-cred-aws-deploy', service: 'AWS', keyType: 'IAM Access Key', name: 'github-actions-deploy', purpose: 'GitHub Actions から本番環境へのデプロイ', permission: 'ECS と ECR の更新', sensitivity: 'critical', hint: 'AKIADEMO0000EXAMPLE1', team: 'demo-team-platform', createdDaysAgo: 180, rotatedDaysAgo: 30, usedDaysAgo: 0, rotationPeriodDays: 90, integration: 'demo-int-aws', issuerStatus: 'active', admins: ['demo-user-sato'], notes: ['demo-note-cicd'], locations: ['demo-loc-gh-aws-key'] },
  { id: 'demo-cred-claude-support', service: 'Claude', keyType: 'API Key', name: 'support-ai', purpose: '問い合わせの分類と返信案の作成', sensitivity: 'high', hint: 'mR4w', team: 'demo-team-data', createdDaysAgo: 88, usedDaysAgo: 0, integration: 'demo-int-anthropic', issuerStatus: 'active', admins: ['demo-user-tanaka'], notes: ['demo-note-ai'], locations: ['demo-loc-gh-claude', 'demo-loc-gcp-claude'] },
  { id: 'demo-cred-slack-deploy', service: 'Slack', keyType: 'Bot Token', name: 'デプロイ通知 Bot', purpose: 'デプロイの開始と結果を Slack に送る', permission: 'chat:write', sensitivity: 'medium', hint: 'c2Lk', team: 'demo-team-platform', createdDaysAgo: 150, notes: ['demo-note-monitoring'], locations: ['demo-loc-gh-slack'] },
  { id: 'demo-cred-gh-deploy-key', service: 'GitHub', keyType: 'Deploy Key', name: 'sample-store/infra: terraform', purpose: 'Terraform の実行環境からの読み取り', permission: '読み取りのみ', sensitivity: 'high', hint: 'SHA256:demoDeployKeyInfra', team: 'demo-team-platform', createdDaysAgo: 200, usedDaysAgo: 1, integration: 'demo-int-github', issuerStatus: 'active', admins: ['demo-user-suzuki'], notes: ['demo-note-cicd'], locations: ['demo-loc-gh-repo-infra'] },
  // 期限切れ
  { id: 'demo-cred-zendesk', service: 'Zendesk', keyType: 'API Token', name: 'Zendesk 連携（問い合わせ AI）', purpose: '問い合わせの取得と返信案の書き込み', sensitivity: 'medium', hint: 'p9Tn', team: 'demo-team-support', createdDaysAgo: 170, rotatedDaysAgo: 100, rotationPeriodDays: 90, admins: ['demo-user-ito', 'demo-user-demo'], notes: ['demo-note-ai'], locations: ['demo-loc-aws-zendesk'] },
  { id: 'demo-cred-gcp-batch', service: 'Google Cloud', keyType: 'Service Account Key', name: 'report-batch@sample-store-prod.iam.gserviceaccount.com', purpose: '売上レポートの日次集計', permission: 'BigQuery の読み取り', sensitivity: 'high', hint: 'a81f', team: 'demo-team-data', createdDaysAgo: 368, usedDaysAgo: 4, integration: 'demo-int-gcp', issuerStatus: 'active', issuerExpiresInDays: -3, admins: ['demo-user-tanaka'], notes: ['demo-note-monitoring'], locations: [] },
  // 期限が近い
  { id: 'demo-cred-cloudflare-purge', service: 'Cloudflare', keyType: 'Account API Token', name: 'cache-purge', purpose: '商品画像の更新時にキャッシュを消す', permission: 'Cache Purge', sensitivity: 'medium', hint: 'e7c0', team: 'demo-team-platform', createdDaysAgo: 110, usedDaysAgo: 1, integration: 'demo-int-cloudflare', issuerStatus: 'active', issuerExpiresInDays: 9, admins: ['demo-user-demo'], notes: ['demo-note-cicd'], locations: ['demo-loc-cf-worker'] },
  { id: 'demo-cred-datadog-app', service: 'Datadog', keyType: 'Application Key', name: 'Datadog モニター管理', purpose: 'モニターの設定を Terraform で管理する', sensitivity: 'medium', hint: '4d1e', team: 'demo-team-platform', createdDaysAgo: 170, rotatedDaysAgo: 72, rotationPeriodDays: 90, notes: ['demo-note-monitoring'], locations: ['demo-loc-aws-datadog'] },
  // ノートに未紐付け
  { id: 'demo-cred-datadog-api', service: 'Datadog', keyType: 'API Key', name: 'Datadog メトリクス送信', purpose: 'アプリからメトリクスを送る', sensitivity: 'low', hint: 'b3f8', team: 'demo-team-platform', createdDaysAgo: 40, notes: [], locations: ['demo-loc-gh-datadog'] },
  // 廃止予定。発行元にはまだ残っている
  { id: 'demo-cred-aws-migration', service: 'AWS', keyType: 'IAM Access Key', name: 'db-migration-tool', purpose: 'データベースの移行作業', sensitivity: 'high', hint: 'AKIADEMO0000EXAMPLE2', owner: 'demo-user-suzuki', createdDaysAgo: 175, usedDaysAgo: 48, integration: 'demo-int-aws', issuerStatus: 'active', revokeNote: '移行が終わったため、IAM ユーザーごと削除する', admins: ['demo-user-suzuki', 'demo-user-demo'], notes: ['demo-note-cicd'], locations: [] },
  // 発行元で失効済み。GitHub Secret には古いキーが残っている
  { id: 'demo-cred-sendgrid-old', service: 'SendGrid', keyType: 'API Key', name: 'SendGrid 旧キー', purpose: '注文確認メールの送信（差し替え済み）', sensitivity: 'medium', hint: 'v0Hs', team: 'demo-team-support', createdDaysAgo: 190, status: 'archived', notes: ['demo-note-audit'], locations: ['demo-loc-gh-sendgrid'] },
  { id: 'demo-cred-claude-trial', service: 'Claude', keyType: 'API Key', name: 'hackathon-trial', purpose: '社内ハッカソンでの検証', sensitivity: 'low', hint: 'K8zb', owner: 'demo-user-tanaka', createdDaysAgo: 86, usedDaysAgo: 60, integration: 'demo-int-anthropic', issuerStatus: 'inactive', admins: ['demo-user-tanaka'], notes: ['demo-note-ai'], locations: [] },
  // 発行元の一覧から消えた
  { id: 'demo-cred-gh-old-deploy-key', service: 'GitHub', keyType: 'Deploy Key', name: 'sample-store/shop-web: old-ci', purpose: '以前の CI からの読み取り', sensitivity: 'medium', hint: 'SHA256:demoDeployKeyOldCi', team: 'demo-team-platform', createdDaysAgo: 199, usedDaysAgo: 45, integration: 'demo-int-github', issuerMissingDaysAgo: 6, notes: ['demo-note-cicd'], locations: [] },
  // 設置先がすべてなくなった
  { id: 'demo-cred-gcp-legacy', service: 'Google Cloud', keyType: 'Service Account Key', name: 'legacy-batch@sample-store-prod.iam.gserviceaccount.com', purpose: '旧バッチからのファイル出力', permission: 'Cloud Storage への書き込み', sensitivity: 'high', hint: '5c2d', team: 'demo-team-data', createdDaysAgo: 200, usedDaysAgo: 14, integration: 'demo-int-gcp', issuerStatus: 'active', notes: ['demo-note-cicd'], locations: ['demo-loc-gh-legacy'] },
  // アーカイブしたのに発行元に残っている
  { id: 'demo-cred-aws-contractor', service: 'AWS', keyType: 'IAM Access Key', name: 'contractor-2025', purpose: '委託先の作業用（契約終了）', sensitivity: 'high', hint: 'AKIADEMO0000EXAMPLE3', team: 'demo-team-platform', createdDaysAgo: 178, usedDaysAgo: 95, status: 'archived', integration: 'demo-int-aws', issuerStatus: 'active', notes: ['demo-note-audit'], locations: [] },
  // 切断した接続に由来する
  { id: 'demo-cred-aws-old', service: 'AWS', keyType: 'IAM Access Key', name: 'staging-app', purpose: '旧ステージング環境のアプリ', sensitivity: 'medium', hint: 'AKIADEMO0000EXAMPLE4', team: 'demo-team-platform', createdDaysAgo: 200, integration: 'demo-int-aws-old', issuerStatus: 'active', notes: ['demo-note-cicd'], locations: ['demo-loc-aws-old'] },
  { id: 'demo-cred-stripe-webhook', service: 'Stripe', keyType: 'Webhook Secret', name: 'Stripe Webhook 署名', purpose: '決済結果の通知が Stripe から来たことの確認', sensitivity: 'high', hint: 'n5Yc', team: 'demo-team-payment', createdDaysAgo: 195, rotatedDaysAgo: 60, rotationPeriodDays: 365, admins: ['demo-user-takahashi'], notes: ['demo-note-payment'], locations: ['demo-loc-gcp-webhook'] },
]

export type DemoLeak = {
  id: string
  /** Access Key ID。DEMO_CREDENTIALS の hint と同じなら台帳にあるキー、なければ台帳にないキーになる */
  identifier: string
  repository: string
  path: string
  line: number
  detectedDaysAgo: number
}

/** 漏洩したキーが見つかったリポジトリのホスト。実在する github.com などにすると、他人のリポジトリへのリンクになりうる */
export const DEMO_LEAK_REPOSITORY_HOST = 'git.example.com'

export const DEMO_LEAKS: readonly DemoLeak[] = [
  { id: 'demo-leak-migration', identifier: 'AKIADEMO0000EXAMPLE2', repository: 'sample-store/db-tools', path: 'scripts/migrate.env', line: 3, detectedDaysAgo: 1 },
  { id: 'demo-leak-migration-doc', identifier: 'AKIADEMO0000EXAMPLE2', repository: 'sample-store/db-tools', path: 'docs/migration.md', line: 42, detectedDaysAgo: 1 },
  { id: 'demo-leak-unregistered', identifier: 'AKIADEMO0000EXAMPLE9', repository: 'sample-store/shop-batch', path: 'config/settings.py', line: 18, detectedDaysAgo: 1 },
]
