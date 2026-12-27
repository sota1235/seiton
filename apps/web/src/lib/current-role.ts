import { cache } from 'react'
import { and, eq, isNull } from 'drizzle-orm'
import { db, users } from '@seiton/db'
import type { UserRole } from '@seiton/shared'

/**
 * 画面の表示制御に使う現在のロール。
 * セッション（JWT）の role は発行時点の値のため、降格を即時反映するには
 * API（withAuth）と同じく DB の最新の role で判定する。
 * 1 リクエスト内で layout と page の両方から呼ばれるため React の cache でメモ化する
 */
export const loadCurrentRole = cache(async (userId: string): Promise<UserRole> => {
  const dbUser = await db.query.users.findFirst({
    where: and(eq(users.id, userId), isNull(users.removedAt)),
    columns: { role: true },
  })
  return (dbUser?.role ?? 'member') as UserRole
})
