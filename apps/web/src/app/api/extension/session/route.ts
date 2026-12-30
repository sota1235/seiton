import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db, organizations, users } from '@seiton/db'
import { withExtensionAuth } from '@/lib/extension-auth'
import { readExtensionVersion } from '@/lib/extension-package'

/**
 * 拡張のハンドシェイク用 whoami。
 * popup がログイン状態・接続先組織と、拡張の更新の案内を表示するために使う。
 * 未ログイン時は withExtensionAuth（withAuth）が 401 を返し、
 * 拡張は seiton のログイン画面へ誘導する
 */
export const GET = withExtensionAuth(async (_req, _ctx, { organizationId, userId, role }) => {
  const [org, user, latestExtensionVersion] = await Promise.all([
    db.query.organizations.findFirst({
      where: eq(organizations.id, organizationId),
      columns: { id: true, name: true },
    }),
    db.query.users.findFirst({
      where: eq(users.id, userId),
      columns: { id: true, name: true, email: true },
    }),
    readExtensionVersion(),
  ])

  if (!org || !user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  return NextResponse.json({
    user: { id: user.id, name: user.name, email: user.email },
    organization: { id: org.id, name: org.name },
    role,
    latestExtensionVersion,
  })
})
