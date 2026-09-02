import { cache } from 'react'
import { notFound, redirect } from 'next/navigation'
import { and, eq } from 'drizzle-orm'
import { db, integrations } from '@seiton/db'
import { auth } from '@/lib/auth'
import { loadCurrentRole } from '@/lib/current-role'

/**
 * 詳細ページの layout と各 page が同じインテグレーションを参照するため、
 * リクエスト内で 1 回だけ取得する（React の cache でメモ化）。
 * 切断済み（disconnected）の行も返す。一覧には出さないが、接続の記録として
 * 残っているスキャン履歴を詳細から確認できるようにするため（docs/integrations/disconnect.md）
 */
export const loadIntegration = cache(async (organizationId: string, id: string) => {
  return db.query.integrations.findFirst({
    where: and(
      eq(integrations.id, id),
      eq(integrations.organizationId, organizationId),
    ),
  })
})

/**
 * 詳細配下のルート（layout / 概要 / スキャン履歴）共通の前処理。
 * 認証 → インテグレーションと最新ロールの取得 → 404 判定を 1 か所にまとめる
 */
export async function loadIntegrationRouteContext(params: Promise<{ id: string }>) {
  const session = await auth()
  if (!session?.user?.organizationId || !session.user.id) redirect('/login')

  const organizationId = session.user.organizationId
  const { id } = await params
  const [integration, role] = await Promise.all([
    loadIntegration(organizationId, id),
    loadCurrentRole(session.user.id),
  ])
  if (!integration) notFound()

  return { organizationId, integration, role }
}
