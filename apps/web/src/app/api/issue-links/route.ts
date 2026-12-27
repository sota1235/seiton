import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAuth } from '@/lib/api-auth'
import { createIssueForSubject } from '@/lib/create-issue'
import { issueErrorResponse } from '@/lib/issue-errors'
import { idSchema } from '@/lib/schemas'

const bodySchema = z.object({
  subjectType: z.enum(['credential', 'location']),
  subjectId: idSchema,
})

/** 要対応の Credential / Location から Issue を作る。組織の外（GitHub）に書き込むため、画面からだけ呼べる */
export const POST = withAuth(
  { sessionOnly: true, permission: ['inventory', 'update'], body: bodySchema, mapError: issueErrorResponse },
  async ({ organizationId, actor, body }) => {
    const issueLink = await createIssueForSubject({
      organizationId,
      subject: { type: body.subjectType, id: body.subjectId },
      actor,
    })
    return NextResponse.json({ issueLink }, { status: 201 })
  },
)
