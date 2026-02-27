import { redirect } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { db, integrations, syncGitHubIntegration } from '@seiton/db'
import { isGitHubIntegrationConfigured } from '@seiton/shared'
import { auth } from '@/lib/auth'
import { IntegrationCard } from './components/integration-card'
import { ConnectGitHub } from './components/connect-github'

export default async function IntegrationsPage() {
  const session = await auth()
  if (!session?.user?.organizationId) redirect('/login')

  // 環境変数の設定状態をDBに同期
  await syncGitHubIntegration(session.user.organizationId)

  const items = await db.query.integrations.findMany({
    where: eq(integrations.organizationId, session.user.organizationId),
    orderBy: (t, { desc }) => [desc(t.createdAt)],
  })

  const gitHubConfigured = isGitHubIntegrationConfigured()
  const hasGitHub = items.some((i) => i.type === 'github')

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
          <IntegrationCard key={item.id} integration={item} />
        ))}
      </div>

      {!hasGitHub && (
        <div className="mt-8">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">利用可能なインテグレーション</h3>
          <ConnectGitHub configured={gitHubConfigured} />
        </div>
      )}
    </div>
  )
}
