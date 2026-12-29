import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db, organizations, users } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

/** 呼び出し元のユーザー・組織・認証方式を返す。CLI の疎通確認とログイン状態の表示に使う */
export const GET = withAuth(async (_req, _ctx, { organizationId, userId, role, token }) => {
  const [user, organization] = await Promise.all([
    db.query.users.findFirst({
      where: eq(users.id, userId),
      columns: { id: true, name: true, email: true },
    }),
    db.query.organizations.findFirst({
      where: eq(organizations.id, organizationId),
      columns: { id: true, name: true },
    }),
  ])

  return NextResponse.json({
    user,
    organization,
    role,
    authMethod: token ? 'token' : 'session',
    token,
  })
})
