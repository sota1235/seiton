import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db, users } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

export const GET = withAuth(async (_req, _ctx, { organizationId }) => {
  const userList = await db.query.users.findMany({
    where: eq(users.organizationId, organizationId),
    orderBy: (users, { asc }) => [asc(users.name)],
  })

  const items = userList.map((user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
  }))

  return NextResponse.json({ items })
})
