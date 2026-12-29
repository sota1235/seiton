import { eq } from 'drizzle-orm'
import type { UserRole } from '@seiton/shared'
import { db, users } from '@seiton/db'

/**
 * Slack のチャンネルを誰の見える範囲に絞るか。admin は絞らない。
 * それ以外は、参加していない非公開チャンネルの名前を見たり、そこへ送ったりできないよう本人の範囲に絞る
 */
export async function slackVisibility({
  userId,
  role,
}: {
  userId: string
  role: UserRole
}): Promise<{ visibleTo?: string }> {
  if (role === 'admin') return {}
  const user = await db.query.users.findFirst({ where: eq(users.id, userId), columns: { email: true } })
  if (!user) throw new Error(`User not found: ${userId}`)
  return { visibleTo: user.email }
}
