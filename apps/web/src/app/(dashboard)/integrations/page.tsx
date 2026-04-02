import { redirect } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { App } from '@octokit/app'
import { OrganizationsClient } from '@google-cloud/resource-manager'
import { db, integrations, syncGitHubIntegration } from '@seiton/db'
import { getGitHubConfig, getGCPConfig, isGitHubIntegrationConfigured, hasPermission } from '@seiton/shared'
import type { UserRole } from '@seiton/shared'
import { hasCredential } from '@seiton/credentials-db/reader'
import { auth } from '@/lib/auth'
import { IntegrationCard } from './components/integration-card'
import { ConnectGitHub } from './components/connect-github'

export type GitHubAppInfo = {
  appName: string
  appSlug: string
  orgName: string
}

export type GCPIntegrationInfo = {
  organizationId: string | null
  organizationDisplayName: string | null
  projectId: string | null
  serviceAccountEmail: string | null
}

async function fetchGitHubAppInfo(config: { appId: string; privateKey: string; installationId: number }): Promise<GitHubAppInfo | null> {
  try {
    const app = new App({
      appId: config.appId,
      privateKey: config.privateKey.replace(/\\n/g, '\n'),
    })

    const octokit = await app.getInstallationOctokit(config.installationId)

    const [appResponse, installationResponse] = await Promise.all([
      app.octokit.request('GET /app'),
      octokit.request('GET /app/installations/{installation_id}', {
        installation_id: config.installationId,
      }),
    ])

    const appData = appResponse.data
    const account = installationResponse.data.account as { login?: string } | null

    return {
      appName: appData?.name ?? 'Unknown',
      appSlug: appData?.slug ?? '',
      orgName: account?.login ?? '',
    }
  } catch (err) {
    console.error('[integrations] Failed to fetch GitHub App info:', err)
    return null
  }
}

function extractGCPInfoFromConfig(config: Record<string, unknown>): GCPIntegrationInfo | null {
  const clientEmail = typeof config['clientEmail'] === 'string' ? config['clientEmail'] : null
  const projectId = typeof config['projectId'] === 'string' ? config['projectId'] : null
  const gcpOrganizationId = typeof config['gcpOrganizationId'] === 'string' ? config['gcpOrganizationId'] : null

  if (!clientEmail && !projectId && !gcpOrganizationId) return null

  return {
    organizationId: gcpOrganizationId,
    organizationDisplayName: null,
    projectId,
    serviceAccountEmail: clientEmail,
  }
}

async function fetchGCPInfoFromEnv(): Promise<GCPIntegrationInfo | null> {
  const config = getGCPConfig()
  if (!config) return null

  let credentials: Record<string, unknown>
  try {
    credentials = JSON.parse(config.serviceAccountKeyJson) as Record<string, unknown>
  } catch {
    return null
  }

  const serviceAccountEmail =
    typeof credentials['client_email'] === 'string' ? credentials['client_email'] : null

  let organizationDisplayName: string | null = null
  if (config.organizationId) {
    try {
      const client = new OrganizationsClient({ credentials })
      const [org] = await client.getOrganization({
        name: `organizations/${config.organizationId}`,
      })
      organizationDisplayName = org?.displayName ?? null
    } catch (err) {
      console.warn('[integrations] Failed to fetch Google Cloud organization name:', err)
    }
  }

  return {
    organizationId: config.organizationId,
    organizationDisplayName,
    projectId: config.projectId,
    serviceAccountEmail,
  }
}

export default async function IntegrationsPage() {
  const session = await auth()
  if (!session?.user?.organizationId) redirect('/login')

  const organizationId = session.user.organizationId

  // 環境変数の設定状態をDBに同期
  await syncGitHubIntegration(organizationId)

  const items = await db.query.integrations.findMany({
    where: eq(integrations.organizationId, organizationId),
    orderBy: (t, { desc }) => [desc(t.createdAt)],
  })

  const role = (session.user.role ?? 'member') as UserRole
  const canCreate = hasPermission(role, 'integration', 'create')

  const gitHubConfigured = isGitHubIntegrationConfigured()
  const hasGitHub = items.some((i) => i.type === 'github')

  // 各 integration の credential 存在チェック & 表示情報取得
  const integrationData = await Promise.all(
    items.map(async (item) => {
      const hasDbCredential = await hasCredential(item.id, organizationId)
      const config = item.config as Record<string, unknown>

      let gitHubAppInfo: GitHubAppInfo | null = null
      let gcpInfo: GCPIntegrationInfo | null = null

      if (item.type === 'github') {
        // config ベースで App 情報を取得（DB credential 設定済みの場合）
        const appId = typeof config['appId'] === 'string' ? config['appId'] : null
        const installationId = typeof config['installationId'] === 'number' ? config['installationId'] : null

        if (appId && installationId) {
          // DB credential or 環境変数から privateKey を使って GitHub API から詳細取得
          const envConfig = getGitHubConfig()
          if (envConfig) {
            gitHubAppInfo = await fetchGitHubAppInfo(envConfig)
          }
        } else if (gitHubConfigured) {
          const envConfig = getGitHubConfig()
          if (envConfig) {
            gitHubAppInfo = await fetchGitHubAppInfo(envConfig)
          }
        }
      }

      if (item.type === 'gcp') {
        // config ベースで GCP 情報を取得
        gcpInfo = extractGCPInfoFromConfig(config)
        // config に情報がない場合は環境変数からフォールバック
        if (!gcpInfo) {
          gcpInfo = await fetchGCPInfoFromEnv()
        }
      }

      return { item, hasDbCredential, gitHubAppInfo, gcpInfo }
    }),
  )

  return (
    <div className="p-8 max-w-3xl">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h2 className="text-2xl font-bold">Integrations</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            外部サービスとの接続を管理します。
          </p>
        </div>
      </div>

      <div className="space-y-4">
        {items.length === 0 && !gitHubConfigured && (
          <p className="text-sm text-muted-foreground">まだ接続されているインテグレーションはありません。</p>
        )}
        {integrationData.map(({ item, hasDbCredential, gitHubAppInfo, gcpInfo }) => (
          <IntegrationCard
            key={item.id}
            integration={item}
            gitHubAppInfo={item.type === 'github' ? gitHubAppInfo : null}
            gcpInfo={item.type === 'gcp' ? gcpInfo : null}
            hasCredential={hasDbCredential}
          />
        ))}
      </div>

      {canCreate && !hasGitHub && (
        <div className="mt-8">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">利用可能なインテグレーション</h3>
          <ConnectGitHub configured={gitHubConfigured} />
        </div>
      )}
    </div>
  )
}
