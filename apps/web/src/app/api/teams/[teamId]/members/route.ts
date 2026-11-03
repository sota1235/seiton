import { NextResponse } from 'next/server'
import { z } from 'zod'
import { addTeamMember, removeTeamMember } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { teamErrorResponse } from '@/lib/team-errors'
import { idSchema, userIdSchema } from '@/lib/schemas'

const paramsSchema = z.object({ teamId: idSchema })

const memberSchema = z.object({
  userId: userIdSchema,
})

export const POST = withAuth(
  {
    permission: ['team', 'manage_members'],
    params: paramsSchema,
    body: memberSchema,
    mapError: teamErrorResponse,
  },
  async ({ organizationId, userId, params, body }) => {
    const member = await addTeamMember({
      teamId: params.teamId,
      userId: body.userId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ member }, { status: 201 })
  },
)

export const DELETE = withAuth(
  {
    permission: ['team', 'manage_members'],
    params: paramsSchema,
    body: memberSchema,
    mapError: teamErrorResponse,
  },
  async ({ organizationId, userId, params, body }) => {
    await removeTeamMember({
      teamId: params.teamId,
      userId: body.userId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ success: true })
  },
)
