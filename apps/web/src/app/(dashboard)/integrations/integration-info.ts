import { awsRegionsFromConfig, type AWSRegionSetting } from '@seiton/shared'

/**
 * integrations.config（非秘密の表示用情報）から一覧の行・詳細の概要に表示する情報を抽出する。
 * config は外部入力由来のため、型ガードを通した値のみを返す。
 * サーバーコンポーネント（page.tsx）から呼ぶが、DB 等に依存しない純粋関数のため
 * 単体テスト可能なようにここへ分離している。
 */

export type GitHubIntegrationInfo = {
  appId: string | null
  installationId: string | null
}

export type GCPIntegrationInfo = {
  organizationId: string | null
  organizationDisplayName: string | null
  projectId: string | null
  serviceAccountEmail: string | null
  serviceAccountUniqueId: string | null
  /** 'impersonation'（キーレス）| 'service_account_key'。導入前の接続では null */
  authMethod: string | null
}

export type CloudflareIntegrationInfo = {
  accountId: string
}

export type AWSIntegrationInfo = {
  roleArn: string | null
  /** Secrets Manager をスキャンするリージョン。未設定なら空 */
  regions: AWSRegionSetting
}

export type OnePasswordIntegrationInfo = {
  syncTag: string | null
  accountUrl: string | null
}

export type DevinIntegrationInfo = {
  /** スキャン対象の組織。null なら Enterprise 全体 */
  organizationId: string | null
}

/** キーレスで接続した Claude の表示情報 */
export type AnthropicIntegrationInfo = {
  organizationId: string | null
  federationRuleId: string | null
  serviceAccountEmail: string | null
}

export function extractGitHubInfoFromConfig(config: Record<string, unknown>): GitHubIntegrationInfo | null {
  const appId = typeof config['appId'] === 'string' ? config['appId'] : (typeof config['appId'] === 'number' ? String(config['appId']) : null)
  const installationId = typeof config['installationId'] === 'string' ? config['installationId'] : (typeof config['installationId'] === 'number' ? String(config['installationId']) : null)

  if (!appId && !installationId) return null

  return { appId, installationId }
}

export function extractGCPInfoFromConfig(config: Record<string, unknown>): GCPIntegrationInfo | null {
  const clientEmail = typeof config['clientEmail'] === 'string' ? config['clientEmail'] : null
  const clientId = typeof config['clientId'] === 'string' ? config['clientId'] : null
  const projectId = typeof config['projectId'] === 'string' ? config['projectId'] : null
  const gcpOrganizationId = typeof config['gcpOrganizationId'] === 'string' ? config['gcpOrganizationId'] : null
  const authMethod = typeof config['gcpAuthMethod'] === 'string' ? config['gcpAuthMethod'] : null

  if (!clientEmail && !projectId && !gcpOrganizationId) return null

  return {
    organizationId: gcpOrganizationId,
    organizationDisplayName: null,
    projectId,
    serviceAccountEmail: clientEmail,
    serviceAccountUniqueId: clientId,
    authMethod,
  }
}

export function extractCloudflareInfoFromConfig(config: Record<string, unknown>): CloudflareIntegrationInfo | null {
  const accountId = typeof config['cloudflareAccountId'] === 'string' ? config['cloudflareAccountId'] : null

  if (!accountId) return null

  return { accountId }
}

export function extractAWSInfoFromConfig(config: Record<string, unknown>): AWSIntegrationInfo | null {
  const roleArn = typeof config['roleArn'] === 'string' ? config['roleArn'] : null
  const regions = awsRegionsFromConfig(config)

  if (!roleArn && regions.length === 0) return null

  return { roleArn, regions }
}

export function extractOnePasswordInfoFromConfig(
  config: Record<string, unknown>,
): OnePasswordIntegrationInfo | null {
  const syncTag =
    typeof config['onepasswordSyncTag'] === 'string' && config['onepasswordSyncTag'] !== ''
      ? config['onepasswordSyncTag']
      : null
  const accountUrl =
    typeof config['onepasswordAccountUrl'] === 'string' && config['onepasswordAccountUrl'] !== ''
      ? config['onepasswordAccountUrl']
      : null

  if (!syncTag && !accountUrl) return null

  return { syncTag, accountUrl }
}

export type GitHubIssuesIntegrationInfo = {
  appId: string | null
  installationId: string | null
  /** Issue の作成先（owner/repo） */
  repository: string | null
}

export function extractGitHubIssuesInfoFromConfig(config: Record<string, unknown>): GitHubIssuesIntegrationInfo {
  const app = extractGitHubInfoFromConfig(config)
  return {
    appId: app?.appId ?? null,
    installationId: app?.installationId ?? null,
    repository: typeof config['issueRepository'] === 'string' ? config['issueRepository'] : null,
  }
}

export function extractDevinInfoFromConfig(config: Record<string, unknown>): DevinIntegrationInfo | null {
  const organizationId = config['devinOrganizationId']
  // 未保存（undefined）は「Enterprise 全体」と区別する
  if (organizationId !== null && typeof organizationId !== 'string') return null
  return { organizationId }
}

/** Admin API Key 方式には表示できる情報がないため null */
export function extractAnthropicInfoFromConfig(config: Record<string, unknown>): AnthropicIntegrationInfo | null {
  if (config['anthropicAuthMethod'] !== 'workload_identity') return null
  const text = (key: string) => (typeof config[key] === 'string' ? config[key] : null)
  return {
    organizationId: text('anthropicOrganizationId'),
    federationRuleId: text('anthropicFederationRuleId'),
    serviceAccountEmail: text('clientEmail'),
  }
}

/** 種別ごとの表示情報をまとめたもの。種別に該当しないキーは null */
export type IntegrationInfoBundle = {
  gitHubInfo: GitHubIntegrationInfo | null
  gcpInfo: GCPIntegrationInfo | null
  cloudflareInfo: CloudflareIntegrationInfo | null
  awsInfo: AWSIntegrationInfo | null
  onePasswordInfo: OnePasswordIntegrationInfo | null
  gitHubIssuesInfo: GitHubIssuesIntegrationInfo | null
  devinInfo: DevinIntegrationInfo | null
  anthropicInfo: AnthropicIntegrationInfo | null
}

/**
 * 種別に応じた抽出関数を呼び分ける。一覧ページ・詳細 layout・概要ページが同じ結果を
 * 使うよう、種別と抽出関数の対応はここだけに置く
 */
export function extractIntegrationInfo(type: string, config: Record<string, unknown>): IntegrationInfoBundle {
  return {
    gitHubInfo: type === 'github' ? extractGitHubInfoFromConfig(config) : null,
    gcpInfo: type === 'gcp' ? extractGCPInfoFromConfig(config) : null,
    cloudflareInfo: type === 'cloudflare' ? extractCloudflareInfoFromConfig(config) : null,
    awsInfo: type === 'aws' ? extractAWSInfoFromConfig(config) : null,
    onePasswordInfo: type === 'onepassword' ? extractOnePasswordInfoFromConfig(config) : null,
    gitHubIssuesInfo: type === 'github_issues' ? extractGitHubIssuesInfoFromConfig(config) : null,
    devinInfo: type === 'devin' ? extractDevinInfoFromConfig(config) : null,
    anthropicInfo: type === 'anthropic' ? extractAnthropicInfoFromConfig(config) : null,
  }
}
