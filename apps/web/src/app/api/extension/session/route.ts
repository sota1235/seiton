import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db, organizations, users } from '@seiton/db'
import { withExtensionAuth } from '@/lib/extension-auth'

/**
 * 拡張のハンドシェイク用 whoami。
 * popup がログイン状態・接続先組織を表示するために使う。
 * 未ログイン時は withExtensionAuth（withAuth）が 401 を返し、
 * 拡張は seiton のログイン画面へ誘導する
 */
export const GET = withExtensionAuth(async (_req, _ctx, { organizationId, userId, role }) => {
  const [org, user] = await Promise.all([
    db.query.organizations.findFirst({
      where: eq(organizations.id, organizationId),
      columns: { id: true, name: true },
    }),
    db.query.users.findFirst({
      where: eq(users.id, userId),
      columns: { id: true, name: true, email: true },
    }),
  ])

  if (!org || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  return NextResponse.json({
    user: { id: user.id, name: user.name, email: user.email },
    organization: { id: org.id, name: org.name },
    role,
  })
})
