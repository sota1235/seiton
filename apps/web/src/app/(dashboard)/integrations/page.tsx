import { redirect } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { db, integrations } from '@seiton/db'
import { auth } from '@/lib/auth'
import { IntegrationCard } from './components/integration-card'
import { ConnectGitHub } from './components/connect-github'

export default async function IntegrationsPage({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string; error?: string }>
}) {
  const session = await auth()
  if (!session?.user?.organizationId) redirect('/login')

  const { connected, error } = await searchParams

  const items = await db.query.integrations.findMany({
    where: eq(integrations.organizationId, session.user.organizationId),
    orderBy: (t, { desc }) => [desc(t.createdAt)],
  })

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

      {connected === 'github' && (
        <div className="mb-6 px-4 py-3 rounded-md bg-green-50 text-green-800 text-sm border border-green-200">
          GitHub App を接続しました。
        </div>
      )}
      {error === 'invalid_callback' && (
        <div className="mb-6 px-4 py-3 rounded-md bg-red-50 text-red-800 text-sm border border-red-200">
          接続に失敗しました。もう一度お試しください。
        </div>
      )}

      <div className="space-y-4">
        {items.length === 0 && (
          <p className="text-sm text-muted-foreground">まだ接続されているインテグレーションはありません。</p>
        )}
        {items.map((item) => (
          <IntegrationCard key={item.id} integration={item} />
        ))}
      </div>

      {!hasGitHub && (
        <div className="mt-8">
          <h3 className="text-sm font-semibold text-gray-700 mb-3">利用可能なインテグレーション</h3>
          <ConnectGitHub />
        </div>
      )}
    </div>
  )
}
