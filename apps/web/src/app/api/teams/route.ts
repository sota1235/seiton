import { NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, teams, createTeam, TeamServiceError } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { teamNameSchema, teamDescriptionSchema } from '@/lib/schemas'

const createTeamSchema = z.object({
  name: teamNameSchema,
  description: teamDescriptionSchema.optional(),
})

export const GET = withAuth(async (_req, _ctx, { organizationId }) => {
  const teamList = await db.query.teams.findMany({
    where: eq(teams.organizationId, organizationId),
    orderBy: (teams, { asc }) => [asc(teams.name)],
  })

  const items = teamList.map((team) => ({
    id: team.id,
    name: team.name,
    description: team.description,
    createdAt: team.createdAt,
    updatedAt: team.updatedAt,
  }))

  return NextResponse.json({ items })
})

export const POST = withAuth(async (req, _ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'team', 'create')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const body = await req.json()
  const parsed = createTeamSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const team = await createTeam({
      organizationId,
      name: parsed.data.name,
      description: parsed.data.description,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ team }, { status: 201 })
  } catch (err) {
    if (err instanceof TeamServiceError && err.code === 'DUPLICATE_NAME') {
      return NextResponse.json({ error: err.message }, { status: 409 })
    }
    throw err
  }
})
