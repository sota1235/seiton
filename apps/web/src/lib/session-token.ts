import { and, eq, isNull } from 'drizzle-orm'
import { db, users } from '@seiton/db'

/**
 * 発行済みのセッションを使い続けてよいか。組織から外された人のセッションは、すぐに使えなくする。
 *
 * DB に接続できないときは true を返す。ここで例外を投げるとセッション Cookie が消され、
 * 一時的な障害で全員がログアウトしてしまう。API は withAuth が在籍を確かめ直すため、この間も通らない
 */
export async function isSessionUserActive(userId: string): Promise<boolean> {
  try {
    const user = await db.query.users.findFirst({
      where: and(eq(users.id, userId), isNull(users.removedAt)),
      columns: { id: true },
    })
    return user !== undefined
  } catch (error) {
    console.error('Failed to check whether the session user is active', error)
    return true
  }
}
