import { redirect } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { App } from '@octokit/app'
import { OrganizationsClient } from '@google-cloud/resource-manager'
import { db, integrations, syncGitHubIntegration } from '@seiton/db'
import { getGitHubConfig, getGCPConfig, isGitHubIntegrationConfigured, hasPermission } from '@seiton/shared'
import type { UserRole } from '@seiton/shared'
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

async function fetchGitHubAppInfo(): Promise<GitHubAppInfo | null> {
  const config = getGitHubConfig()
  if (!config) return null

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

async function fetchGCPInfo(): Promise<GCPIntegrationInfo | null> {
  const config = getGCPConfig()
  if (!config) return null

  // getGCPConfig のバリデーションを通過しているため JSON パースは安全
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

  // 環境変数の設定状態をDBに同期
  await syncGitHubIntegration(session.user.organizationId)

  const items = await db.query.integrations.findMany({
    where: eq(integrations.organizationId, session.user.organizationId),
    orderBy: (t, { desc }) => [desc(t.createdAt)],
  })

  const role = (session.user.role ?? 'member') as UserRole
  const canCreate = hasPermission(role, 'integration', 'create')

  const gitHubConfigured = isGitHubIntegrationConfigured()
  const hasGitHub = items.some((i) => i.type === 'github')

  // GitHub が接続済みの場合は App 情報を取得
  const gitHubAppInfo = gitHubConfigured ? await fetchGitHubAppInfo() : null

  // Google Cloud の設定情報を取得
  const gcpInfo = await fetchGCPInfo()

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
        {items.map((item) => (
          <IntegrationCard
            key={item.id}
            integration={item}
            gitHubAppInfo={item.type === 'github' ? gitHubAppInfo : null}
            gcpInfo={item.type === 'gcp' ? gcpInfo : null}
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
