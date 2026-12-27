import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { db, users } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

export const GET = withAuth(async (_req, _ctx, { organizationId, userId, role }) => {
  const userList = await db.query.users.findMany({
    where: and(eq(users.organizationId, organizationId), isNull(users.removedAt)),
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
    createdAt: user.createdAt,
    teams: user.teamMembers.map((tm) => ({
      id: tm.team.id,
      name: tm.team.name,
    })),
  }))

  return NextResponse.json({ items, currentUserId: userId, currentUserRole: role })
})
