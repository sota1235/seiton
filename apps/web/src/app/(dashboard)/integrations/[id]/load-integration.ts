import { cache } from 'react'
import { and, eq } from 'drizzle-orm'
import { db, integrations, users } from '@seiton/db'
import type { UserRole } from '@seiton/shared'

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
 * admin 限定の操作・データを扱うページのため、セッション（JWT）の role ではなく
 * API（withAuth）と同じく DB の最新の role で判定する（降格の即時反映）
 */
export const loadCurrentRole = cache(async (userId: string): Promise<UserRole> => {
  const dbUser = await db.query.users.findFirst({
    where: eq(users.id, userId),
    columns: { role: true },
  })
  return (dbUser?.role ?? 'member') as UserRole
})
