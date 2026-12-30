import { and, eq } from 'drizzle-orm'
import { db, identityCredentials, getDefaultIssueLabels } from '@seiton/db'
import { awsExternalIdForOrganization, hasPermission, isIssueIntegrationType, ownerLabelKeysFromConfig } from '@seiton/shared'
import { hasCredential } from '@seiton/credentials-db/reader'
import { isKeylessAnthropicEnabled } from '@/lib/gcp-tenant-provisioning'
import { extractIntegrationInfo } from '../integration-info'
import { usesStoredCredential } from '../integration-summary'
import { IntegrationOverview } from './components/integration-overview'
import { loadIntegrationRouteContext } from './load-integration'

/** 詳細ページの「概要」タブ。ヘッダーとタブは layout.tsx が描画する */
export default async function IntegrationOverviewPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { organizationId, integration, role } = await loadIntegrationRouteContext(params)

  const info = extractIntegrationInfo(integration.type, integration.config as Record<string, unknown>)

  const [hasDbCredential, managedCredential, defaultIssueLabels] = await Promise.all([
    // キーを預からない種別（AWS）では credentials DB を引かない（一覧ページと同じ扱い）
    usesStoredCredential(integration.type)
      ? hasCredential(integration.id, organizationId)
      : Promise.resolve(false),
    // セルフインベントリの管理 Credential（「インベントリで見る」リンク用）
    db.query.identityCredentials.findFirst({
      columns: { id: true },
      where: and(
        eq(identityCredentials.organizationId, organizationId),
        eq(identityCredentials.managedIntegrationId, integration.id),
      ),
    }),
    isIssueIntegrationType(integration.type)
      ? getDefaultIssueLabels(organizationId, integration.type)
      : Promise.resolve([]),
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
      ownerLabelKeys={ownerLabelKeysFromConfig(integration.config)}
      defaultIssueLabels={defaultIssueLabels}
      awsExternalId={awsExternalIdForOrganization(organizationId)}
      hasCredential={hasDbCredential}
      anthropicKeylessEnabled={isKeylessAnthropicEnabled()}
      managedCredentialId={managedCredential?.id ?? null}
      canUpdate={hasPermission(role, 'integration', 'update')}
      canDelete={hasPermission(role, 'integration', 'delete')}
    />
  )
}
