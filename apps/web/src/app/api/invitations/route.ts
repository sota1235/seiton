import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createInvitation, listInvitations } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { invitationErrorResponse } from '@/lib/invitation-errors'

const bodySchema = z.object({
  email: z.string().trim().max(254).email(),
  role: z.enum(['admin', 'member']),
})

/** 招待の一覧。組織の外の人のメールアドレスを含むため、招待できる人だけが見られる */
export const GET = withAuth({ permission: ['user', 'invite'] }, async ({ organizationId }) => {
  return NextResponse.json({ items: await listInvitations(organizationId) })
})

export const POST = withAuth(
  { sessionOnly: true, permission: ['user', 'invite'], body: bodySchema, mapError: invitationErrorResponse },
  async ({ organizationId, actor, body }) => {
    const invitation = await createInvitation({ organizationId, actor, email: body.email, role: body.role })
    return NextResponse.json({ invitation }, { status: 201 })
  },
)
