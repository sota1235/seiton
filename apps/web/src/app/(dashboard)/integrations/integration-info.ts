/**
 * integrations.config（非秘密の表示用情報）からカード表示用の情報を抽出する。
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
  region: string | null
}

export type OnePasswordIntegrationInfo = {
  syncTag: string | null
  accountUrl: string | null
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
  const region = typeof config['region'] === 'string' ? config['region'] : null

  if (!roleArn && !region) return null

  return { roleArn, region }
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
