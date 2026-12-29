import { redirect } from 'next/navigation'
import { hasPermission } from '@seiton/shared'
import { AuditHistoryList } from '../../../inventory/components/audit-history-page'
import { loadIntegrationRouteContext } from '../load-integration'

/** 詳細ページの「変更履歴」タブ */
export default async function IntegrationHistoryTab({ params }: { params: Promise<{ id: string }> }) {
  const { integration, role } = await loadIntegrationRouteContext(params)
  if (!hasPermission(role, 'integration', 'view_history')) redirect(`/integrations/${integration.id}`)

  return <AuditHistoryList apiPath={`/api/integrations/${integration.id}/history`} />
}
