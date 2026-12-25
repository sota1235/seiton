import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { db, users } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

/**
 * 組織のユーザー一覧。
 *
 * 既定では有効なユーザーだけを返す。この一覧は管理者・チームメンバーの選択肢としても
 * 使われるため、無効化されたユーザーが選択肢に出ないようにする（割り当てそのものは、
 * サービス層が拒否する。packages/db/src/services/tenant-validation.ts）。
 * ユーザー管理画面のように無効化されたユーザーも表示する場合は `includeDeactivated=true` を付ける
 */
export const GET = withAuth(async (req, _ctx, { organizationId, userId, role }) => {
  const includeDeactivated = new URL(req.url).searchParams.get('includeDeactivated') === 'true'

  const userList = await db.query.users.findMany({
    where: includeDeactivated
      ? eq(users.organizationId, organizationId)
      : and(eq(users.organizationId, organizationId), isNull(users.deactivatedAt)),
    orderBy: (users, { asc }) => [asc(users.name)],
    with: {
      teamMembers: {
        with: {
          team: true,
        },
      },
    },
  })

  const items = userList.map((user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    deactivatedAt: user.deactivatedAt,
    createdAt: user.createdAt,
    teams: user.teamMembers.map((tm) => ({
      id: tm.team.id,
      name: tm.team.name,
    })),
  }))

  return NextResponse.json({ items, currentUserId: userId, currentUserRole: role })
})
