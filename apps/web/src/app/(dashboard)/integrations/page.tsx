import { redirect } from 'next/navigation'
import { and, eq, inArray, isNotNull } from 'drizzle-orm'
import { db, integrations, identityCredentials, getLatestScanLogs } from '@seiton/db'
import { hasPermission } from '@seiton/shared'
import type { UserRole } from '@seiton/shared'
import { hasCredential } from '@seiton/credentials-db/reader'
import { auth } from '@/lib/auth'
import { IntegrationCard } from './components/integration-card'
import { AvailableIntegrationsSection } from './components/available-integrations-section'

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
}

export type AWSIntegrationInfo = {
  roleArn: string | null
  region: string | null
}

function extractGitHubInfoFromConfig(config: Record<string, unknown>): GitHubIntegrationInfo | null {
  const appId = typeof config['appId'] === 'string' ? config['appId'] : (typeof config['appId'] === 'number' ? String(config['appId']) : null)
  const installationId = typeof config['installationId'] === 'string' ? config['installationId'] : (typeof config['installationId'] === 'number' ? String(config['installationId']) : null)

  if (!appId && !installationId) return null

  return { appId, installationId }
}

function extractAWSInfoFromConfig(config: Record<string, unknown>): AWSIntegrationInfo | null {
  const roleArn = typeof config['roleArn'] === 'string' ? config['roleArn'] : null
  const region = typeof config['region'] === 'string' ? config['region'] : null

  if (!roleArn && !region) return null

  return { roleArn, region }
}

function extractGCPInfoFromConfig(config: Record<string, unknown>): GCPIntegrationInfo | null {
  const clientEmail = typeof config['clientEmail'] === 'string' ? config['clientEmail'] : null
  const clientId = typeof config['clientId'] === 'string' ? config['clientId'] : null
  const projectId = typeof config['projectId'] === 'string' ? config['projectId'] : null
  const gcpOrganizationId = typeof config['gcpOrganizationId'] === 'string' ? config['gcpOrganizationId'] : null

  if (!clientEmail && !projectId && !gcpOrganizationId) return null

  return {
    organizationId: gcpOrganizationId,
    organizationDisplayName: null,
    projectId,
    serviceAccountEmail: clientEmail,
    serviceAccountUniqueId: clientId,
  }
}

export default async function IntegrationsPage() {
  const session = await auth()
  if (!session?.user?.organizationId) redirect('/login')

  const organizationId = session.user.organizationId

  const items = await db.query.integrations.findMany({
    where: eq(integrations.organizationId, organizationId),
    orderBy: (t, { desc }) => [desc(t.createdAt)],
  })

  const role = (session.user.role ?? 'member') as UserRole
  const canCreate = hasPermission(role, 'integration', 'create')

  // セルフインベントリの管理 Credential（「インベントリで見る」リンク用）
  const managedCredentials = items.length > 0
    ? await db.query.identityCredentials.findMany({
        columns: { id: true, managedIntegrationId: true },
        where: and(
          eq(identityCredentials.organizationId, organizationId),
          isNotNull(identityCredentials.managedIntegrationId),
          inArray(identityCredentials.managedIntegrationId, items.map((i) => i.id)),
        ),
      })
    : []
  const managedCredentialByIntegration = new Map(
    managedCredentials.map((c) => [c.managedIntegrationId, c.id]),
  )

  // カードに最新スキャンのステータスを表示するため、全インテグレーション分を 1 クエリで取得する
  const latestScanLogByIntegration = await getLatestScanLogs(
    organizationId,
    items.map((i) => i.id),
  )

  // 各 integration の credential 存在チェック & 表示情報取得
  const integrationData = await Promise.all(
    items.map(async (item) => {
      const hasDbCredential = await hasCredential(item.id, organizationId)
      const config = item.config as Record<string, unknown>

      let gcpInfo: GCPIntegrationInfo | null = null
      let gitHubInfo: GitHubIntegrationInfo | null = null
      let awsInfo: AWSIntegrationInfo | null = null
      if (item.type === 'gcp') {
        gcpInfo = extractGCPInfoFromConfig(config)
      } else if (item.type === 'github') {
        gitHubInfo = extractGitHubInfoFromConfig(config)
      } else if (item.type === 'aws') {
        awsInfo = extractAWSInfoFromConfig(config)
      }

      const latestLog = latestScanLogByIntegration.get(item.id)
      const latestScanLog = latestLog
        ? { status: latestLog.status, startedAt: latestLog.startedAt.toISOString() }
        : null

      return { item, hasDbCredential, gcpInfo, gitHubInfo, awsInfo, latestScanLog }
    }),
  )

  return (
    <div className="p-4 sm:p-8 max-w-3xl">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h2 className="text-2xl font-bold">Integrations</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            外部サービスとの接続を管理します。
          </p>
        </div>
      </div>

      <div className="space-y-4">
        {items.length === 0 && (
          <p className="text-sm text-muted-foreground">まだ接続されているインテグレーションはありません。</p>
        )}
        {integrationData.map(({ item, hasDbCredential, gcpInfo, gitHubInfo, awsInfo, latestScanLog }) => (
          <IntegrationCard
            key={item.id}
            integration={item}
            gcpInfo={item.type === 'gcp' ? gcpInfo : null}
            gitHubInfo={item.type === 'github' ? gitHubInfo : null}
            awsInfo={item.type === 'aws' ? awsInfo : null}
            hasCredential={hasDbCredential}
            managedCredentialId={managedCredentialByIntegration.get(item.id) ?? null}
            latestScanLog={latestScanLog}
          />
        ))}
      </div>

      {canCreate && <AvailableIntegrationsSection />}
    </div>
  )
}
