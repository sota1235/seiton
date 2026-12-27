import { NextResponse } from 'next/server'
import { z } from 'zod'
import { unlinkIssue } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { issueErrorResponse } from '@/lib/issue-errors'
import { idSchema } from '@/lib/schemas'

/** Issue との紐付けを外す。GitHub の Issue はそのまま残る */
export const DELETE = withAuth(
  {
    sessionOnly: true,
    permission: ['inventory', 'update'],
    params: z.object({ id: idSchema }),
    mapError: issueErrorResponse,
  },
  async ({ organizationId, actor, params }) => {
    await unlinkIssue({ organizationId, linkId: params.id, actor })
    return new NextResponse(null, { status: 204 })
  },
)
