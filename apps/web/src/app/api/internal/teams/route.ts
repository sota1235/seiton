import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { db, teams } from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'

export const GET = withInternalAuth(async (_req, _ctx, { organizationId }) => {
  const teamList = await db.query.teams.findMany({
    where: eq(teams.organizationId, organizationId),
    orderBy: (teams, { asc }) => [asc(teams.name)],
  })

  const items = teamList.map((team) => ({
    id: team.id,
    name: team.name,
  }))

  return NextResponse.json({ items })
})
