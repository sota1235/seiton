import type { JWT } from 'next-auth/jwt'
import { and, eq, isNull } from 'drizzle-orm'
import { db, users } from '@seiton/db'

/**
 * セッションの有効期間（秒）。ログインからこの時間が過ぎると、使い続けていても失効し、
 * Google でのログインをやり直すことになる（docs/adr/042-session-absolute-lifetime.md）。
 *
 * Auth.js の既定では、アクセスのたびに期限が延びる（30 日）。使い続けている限り失効しないため、
 * Google 側でアカウントが停止・削除されても、盗まれた Cookie でも、入り続けられる。
 * 延ばさずに Google の認証を通し直させて、その期間を区切る
 */
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60

/** いまの時刻（UNIX 秒）。セッションに入れるログインの時刻と同じ単位 */
export function nowInSeconds(): number {
  return Math.floor(Date.now() / 1000)
}

/**
 * ログインから有効期間が過ぎているか。
 * ログインの時刻を持たないセッション（この仕組みを入れる前に発行したもの）は、
 * いつのものか分からないため、期限切れとして扱う
 */
export function isSessionExpired(token: JWT, nowSeconds: number): boolean {
  const { signedInAt } = token
  if (typeof signedInAt !== 'number' || !Number.isFinite(signedInAt)) return true
  return nowSeconds - signedInAt >= SESSION_MAX_AGE_SECONDS
}

/**
 * 発行済みのセッションを確かめ、DB の最新の状態を反映する。
 * ログインから 7 日を過ぎたセッションと、組織から外された人は null（ログアウト扱い）にする。
 * ロールの変更は、再ログインを待たずに反映する。ログインの時刻は変えない（使っても期限は延びない）。
 *
 * DB に接続できないときは、元のトークンをそのまま返す。ここで例外を投げるとセッション Cookie が消され、
 * 一時的な障害で全員がログアウトしてしまう。API は withAuth が在籍とロールを確かめ直すため、この間も通らない
 */
export async function refreshSessionToken(token: JWT, nowSeconds: number = nowInSeconds()): Promise<JWT | null> {
  // DB を見る前に確かめる。DB に接続できない間も、期限切れのセッションは通さない
  if (isSessionExpired(token, nowSeconds)) return null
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
