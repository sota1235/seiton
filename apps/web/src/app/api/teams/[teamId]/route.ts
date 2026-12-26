import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, teams, updateTeam, deleteTeam } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { teamErrorResponse } from '@/lib/team-errors'
import { idSchema, teamNameSchema, teamDescriptionSchema } from '@/lib/schemas'

const paramsSchema = z.object({ teamId: idSchema })

const updateTeamSchema = z.object({
  name: teamNameSchema.optional(),
  description: teamDescriptionSchema.nullable().optional(),
})

export const GET = withAuth({ params: paramsSchema }, async ({ organizationId, params }) => {
  const team = await db.query.teams.findFirst({
    where: and(eq(teams.id, params.teamId), eq(teams.organizationId, organizationId)),
    with: {
      teamMembers: {
        with: {
          user: true,
        },
      },
    },
  })

  if (!team) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  return NextResponse.json({
    team: {
      id: team.id,
      name: team.name,
      description: team.description,
      createdAt: team.createdAt,
      updatedAt: team.updatedAt,
      members: team.teamMembers.map((m) => ({
        id: m.id,
        userId: m.user.id,
        name: m.user.name,
        email: m.user.email,
        joinedAt: m.createdAt,
      })),
    },
  })
})

export const PATCH = withAuth(
  { permission: ['team', 'update'], params: paramsSchema, body: updateTeamSchema, mapError: teamErrorResponse },
  async ({ organizationId, userId, params, body }) => {
    const team = await updateTeam({
      teamId: params.teamId,
      organizationId,
      updates: body,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ team })
  },
)

export const DELETE = withAuth(
  { permission: ['team', 'delete'], params: paramsSchema, mapError: teamErrorResponse },
  async ({ organizationId, userId, params }) => {
    await deleteTeam({
      teamId: params.teamId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  },
)
