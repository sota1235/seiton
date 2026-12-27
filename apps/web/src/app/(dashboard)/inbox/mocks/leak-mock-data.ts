/** 漏洩したキーの画面モックに使う架空のデータ（docs/specs/spec-leak-matching.md） */

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()

export type LeakPlace = {
  repository: string
  path: string
  line: number
  commit: string
  url: string
  firstDetectedAt: string
}

export type LeakedKey = {
  id: string
  /** 台帳の Credential の名前。台帳にないキーは null */
  credentialName: string | null
  serviceName: string
  keyTypeName: string
  identifierHint: string
  /** disabled は発行元で無効化されただけの状態。戻せるので解消とはみなさない */
  state: 'active' | 'disabled' | 'unregistered'
  dismissed?: boolean
  places: LeakPlace[]
}

function place(repository: string, path: string, line: number, commit: string, days: number): LeakPlace {
  return {
    repository,
    path,
    line,
    commit,
    url: `https://github.com/${repository}/blob/${commit}/${path}#L${line}`,
    firstDetectedAt: daysAgo(days),
  }
}

export const LEAKED_KEYS: LeakedKey[] = [
  {
    id: 'ci-deploy',
    credentialName: 'ci-deploy',
    serviceName: 'AWS',
    keyTypeName: 'IAM Access Key',
    identifierHint: 'AKIAIOSFODNN7EXAMPLE',
    state: 'active',
    places: [
      place('example-inc/backend', '.env.production', 12, '48aa0c3', 2),
      place('example-inc/infra-tools', 'scripts/legacy/upload-assets.sh', 7, 'b71f9e2', 2),
    ],
  },
  {
    id: 'report-exporter',
    credentialName: 'report-exporter@example-prod.iam.gserviceaccount.com',
    serviceName: 'Google Cloud',
    keyTypeName: 'Service Account Key',
    identifierHint: '28836c1041d45bf34597a60a33f9f86413ebbad9',
    state: 'active',
    places: [place('example-inc/analytics', 'config/service-account.json', 5, '9c02d1a', 5)],
  },
  {
    id: 'unregistered',
    credentialName: null,
    serviceName: 'AWS',
    keyTypeName: 'IAM Access Key',
    identifierHint: 'AKIAEXAMPLE44QH8DHB2',
    state: 'unregistered',
    places: [place('example-inc/mobile-app', 'fastlane/.env', 3, 'e40b8d7', 5)],
  },
  {
    id: 'old-batch',
    credentialName: 'old-batch',
    serviceName: 'AWS',
    keyTypeName: 'IAM Access Key',
    identifierHint: 'AKIAJQ3EXAMPLEBATCH1',
    state: 'disabled',
    places: [place('example-inc/batch', 'docker-compose.yml', 28, '0d6e5f4', 5)],
  },
  {
    id: 'test-fixture',
    credentialName: null,
    serviceName: 'AWS',
    keyTypeName: 'IAM Access Key',
    identifierHint: 'AKIATESTEXAMPLE00001',
    state: 'unregistered',
    dismissed: true,
    places: [place('example-inc/backend', 'test/fixtures/aws.json', 4, '48aa0c3', 5)],
  },
]

export const LINKED_LOCATIONS = [
  {
    id: 'loc-1',
    identifier: 'AWS_ACCESS_KEY_ID',
    serviceName: 'GitHub',
    path: 'example-inc/backend',
    lastSeenAt: daysAgo(0),
  },
  {
    id: 'loc-2',
    identifier: 'prod/deploy/aws-access-key',
    serviceName: 'Google Cloud',
    path: 'example-prod/deploy-aws-access-key',
    lastSeenAt: daysAgo(0),
  },
]

export const CI_DEPLOY_CREDENTIAL = {
  id: 'ci-deploy',
  service: { id: 'aws', name: 'AWS' },
  keyType: { id: 'iam', name: 'IAM Access Key' },
  name: 'ci-deploy',
  purpose: 'GitHub Actions から本番へのデプロイ',
  permissions: null,
  sensitivityLevel: 'high',
  ownerTeamName: 'Platform',
  ownerTeamId: 'team-1',
  identifierHint: 'AKIAIOSFODNN7EXAMPLE',
  configUrl: 'https://console.aws.amazon.com/iam/home#/users/details/ci-deploy?section=security_credentials',
  lastRotatedAt: daysAgo(210),
  lastUsedAt: daysAgo(0),
  rotationPeriodDays: null,
  status: 'active',
  sourceIntegrationId: 'int-aws',
  sourceIntegration: { id: 'int-aws', displayName: 'AWS（本番）', status: 'active' },
  issuerSyncedAt: daysAgo(0),
  revocationGuide: {
    url: null,
    text: 'AWS コンソールの IAM → ユーザー → 対象ユーザーの「セキュリティ認証情報」タブから該当アクセスキーを無効化し、影響がないことを確認してから削除する。',
  },
  enrichedAt: daysAgo(200),
  enrichmentSource: 'scanner',
}

export const ADMINS = [{ userId: 'u1', name: '佐藤 花子', email: 'hanako@example.com' }]
