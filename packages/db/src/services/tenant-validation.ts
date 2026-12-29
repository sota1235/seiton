import { and, eq, inArray, isNull } from 'drizzle-orm'
import { db } from '../index'
import { users } from '../schema/users'
import { teams } from '../schema/teams'

/**
 * 外部から渡された ID が呼び出し元の組織に属するかを検証するヘルパー群。
 *
 * credential / location / team といった「操作対象」の組織スコープは各サービスで
 * 確認されているが、そこに紐付ける userId / teamId は外部入力のまま INSERT されて
 * いたため、他組織の ID を自組織のレコードに紐付けられる状態だった。
 *
 * 例外の型はサービスごとに異なる（AdminServiceError / TeamServiceError など）ため、
 * ここでは真偽値のみを返し、エラー生成は呼び出し側に任せる。
 */

/** userId が organizationId に在籍中のユーザーかどうか */
export async function userBelongsToOrg(
  userId: string,
  organizationId: string,
): Promise<boolean> {
  const user = await db.query.users.findFirst({
    columns: { id: true },
    where: and(eq(users.id, userId), eq(users.organizationId, organizationId), isNull(users.removedAt)),
  })
  return user !== undefined
}

/** userIds がすべて organizationId に在籍中のユーザーかどうか（一括版。N+1 回避用） */
export async function usersBelongToOrg(
  userIds: string[],
  organizationId: string,
): Promise<boolean> {
  const uniqueIds = [...new Set(userIds)]
  if (uniqueIds.length === 0) return true
  const rows = await db.query.users.findMany({
    columns: { id: true },
    where: and(inArray(users.id, uniqueIds), eq(users.organizationId, organizationId), isNull(users.removedAt)),
  })
  return rows.length === uniqueIds.length
}

/** teamId が organizationId に属するチームかどうか */
export async function teamBelongsToOrg(
  teamId: string,
  organizationId: string,
): Promise<boolean> {
  const team = await db.query.teams.findFirst({
    columns: { id: true },
    where: and(eq(teams.id, teamId), eq(teams.organizationId, organizationId)),
  })
  return team !== undefined
}
