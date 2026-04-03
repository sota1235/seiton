import { redirect } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { db, integrations } from '@seiton/db'
import { hasPermission } from '@seiton/shared'
import type { UserRole } from '@seiton/shared'
import { hasCredential } from '@seiton/credentials-db/reader'
import { auth } from '@/lib/auth'
import { IntegrationCard } from './components/integration-card'

export type GCPIntegrationInfo = {
  organizationId: string | null
  organizationDisplayName: string | null
  projectId: string | null
  serviceAccountEmail: string | null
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

  // 各 integration の credential 存在チェック & 表示情報取得
  const integrationData = await Promise.all(
    items.map(async (item) => {
      const hasDbCredential = await hasCredential(item.id, organizationId)
      const config = item.config as Record<string, unknown>

      let gcpInfo: GCPIntegrationInfo | null = null
      if (item.type === 'gcp') {
        gcpInfo = extractGCPInfoFromConfig(config)
      }

      return { item, hasDbCredential, gcpInfo }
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
        {items.length === 0 && (
          <p className="text-sm text-muted-foreground">まだ接続されているインテグレーションはありません。</p>
        )}
        {integrationData.map(({ item, hasDbCredential, gcpInfo }) => (
          <IntegrationCard
            key={item.id}
            integration={item}
            gcpInfo={item.type === 'gcp' ? gcpInfo : null}
            hasCredential={hasDbCredential}
          />
        ))}
      </div>

      {canCreate && (
        <div className="mt-8">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">利用可能なインテグレーション</h3>
        </div>
      )}
    </div>
  )
}
