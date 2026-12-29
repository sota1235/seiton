import type { JWT } from 'next-auth/jwt'
import { and, eq, isNull } from 'drizzle-orm'
import { db, users } from '@seiton/db'

/**
 * 発行済みのセッションに、DB の最新の状態を反映する。
 * ロールの変更は再ログインを待たずに反映し、組織から外された人は null（ログアウト扱い）にする。
 *
 * DB に接続できないときは、元のトークンをそのまま返す。ここで例外を投げるとセッション Cookie が消され、
 * 一時的な障害で全員がログアウトしてしまう。API は withAuth が在籍とロールを確かめ直すため、この間も通らない
 */
export async function refreshSessionToken(token: JWT): Promise<JWT | null> {
  if (!token.userId) return token
  try {
    const user = await db.query.users.findFirst({
      where: and(eq(users.id, token.userId), isNull(users.removedAt)),
      columns: { role: true },
    })
    return user ? { ...token, role: user.role } : null
  } catch (error) {
    console.error('Failed to refresh the session from the database', error)
    return token
  }
}
