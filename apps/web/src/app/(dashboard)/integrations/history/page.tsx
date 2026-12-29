import { redirect } from 'next/navigation'
import { hasPermission } from '@seiton/shared'
import { auth } from '@/lib/auth'
import { loadCurrentRole } from '@/lib/current-role'
import { AuditHistoryPage } from '../../inventory/components/audit-history-page'

/** すべての接続の変更履歴。一覧に出ない、切断・削除した接続の分も含む */
export default async function IntegrationsHistoryPage() {
  const session = await auth()
  if (!session?.user?.organizationId || !session.user.id) redirect('/login')
  const role = await loadCurrentRole(session.user.id)
  if (!hasPermission(role, 'integration', 'view_history')) redirect('/integrations')

  return (
    <AuditHistoryPage
      apiPath="/api/integrations/history"
      backHref="/integrations"
      backLabel="Integrations に戻る"
      showIntegration
    />
  )
}
