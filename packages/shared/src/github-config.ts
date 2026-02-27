export type GitHubIntegrationMethod = 'private_key' | 'kms'

export type GitHubConfig = {
  method: GitHubIntegrationMethod
  appId: string
  privateKey: string
  installationId: number
}

export function getGitHubConfig(): GitHubConfig | null {
  const appId = process.env['GITHUB_APP_ID']
  const privateKey = process.env['GITHUB_APP_PRIVATE_KEY']
  const installationIdStr = process.env['GITHUB_APP_INSTALLATION_ID']
  const method = (process.env['GITHUB_INTEGRATION_METHOD'] ?? 'private_key') as GitHubIntegrationMethod

  if (!appId || !privateKey || !installationIdStr) {
    return null
  }

  const installationId = Number(installationIdStr)
  if (Number.isNaN(installationId)) {
    return null
  }

  return { method, appId, privateKey, installationId }
}

export function isGitHubIntegrationConfigured(): boolean {
  return getGitHubConfig() !== null
}
