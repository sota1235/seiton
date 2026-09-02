import { notFound, redirect } from 'next/navigation'
import { and, eq } from 'drizzle-orm'
import { db, identityCredentials } from '@seiton/db'
import { hasPermission } from '@seiton/shared'
import { hasCredential } from '@seiton/credentials-db/reader'
import { auth } from '@/lib/auth'
import {
  extractAWSInfoFromConfig,
  extractCloudflareInfoFromConfig,
  extractGCPInfoFromConfig,
  extractGitHubInfoFromConfig,
  extractOnePasswordInfoFromConfig,
} from '../integration-info'
import type { IntegrationInfoBundle } from '../integration-summary'
import { IntegrationOverview } from './components/integration-overview'
import { loadCurrentRole, loadIntegration } from './load-integration'

/** 詳細ページの「概要」タブ。ヘッダーとタブは layout.tsx が描画する */
export default async function IntegrationOverviewPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const session = await auth()
  if (!session?.user?.organizationId || !session.user.id) redirect('/login')

  const organizationId = session.user.organizationId
  const { id } = await params

  const [integration, role] = await Promise.all([
    loadIntegration(organizationId, id),
    loadCurrentRole(session.user.id),
  ])
  if (!integration) notFound()

  const config = integration.config as Record<string, unknown>
  const info: IntegrationInfoBundle = {
    gitHubInfo: integration.type === 'github' ? extractGitHubInfoFromConfig(config) : null,
    gcpInfo: integration.type === 'gcp' ? extractGCPInfoFromConfig(config) : null,
    cloudflareInfo: integration.type === 'cloudflare' ? extractCloudflareInfoFromConfig(config) : null,
    awsInfo: integration.type === 'aws' ? extractAWSInfoFromConfig(config) : null,
    onePasswordInfo: integration.type === 'onepassword' ? extractOnePasswordInfoFromConfig(config) : null,
  }

  const [hasDbCredential, managedCredential] = await Promise.all([
    hasCredential(integration.id, organizationId),
    // セルフインベントリの管理 Credential（「インベントリで見る」リンク用）
    db.query.identityCredentials.findFirst({
      columns: { id: true },
      where: and(
        eq(identityCredentials.organizationId, organizationId),
        eq(identityCredentials.managedIntegrationId, integration.id),
      ),
    }),
  ])

  return (
    <IntegrationOverview
      integration={{
        id: integration.id,
        type: integration.type,
        status: integration.status,
        displayName: integration.displayName,
        lastError: integration.lastError,
      }}
      info={info}
      hasCredential={hasDbCredential}
      managedCredentialId={managedCredential?.id ?? null}
      canUpdate={hasPermission(role, 'integration', 'update')}
      canDelete={hasPermission(role, 'integration', 'delete')}
    />
  )
}
