import { NextResponse } from 'next/server'
import { z } from 'zod'
import { saveDefaultIssueLabels } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { issueErrorResponse } from '@/lib/issue-errors'
import { idSchema, issueLabelsSchema } from '@/lib/schemas'

const paramsSchema = z.object({ id: idSchema })
const bodySchema = z.object({ labels: issueLabelsSchema }).strict()

/** オーナーチームの設定がないときに、作成する Issue に付けるラベルを変える */
export const PUT = withAuth(
  {
    sessionOnly: true,
    permission: ['integration', 'update'],
    params: paramsSchema,
    body: bodySchema,
    mapError: issueErrorResponse,
  },
  async ({ organizationId, actor, params, body: { labels } }) => {
    await saveDefaultIssueLabels({ organizationId, integrationId: params.id, labels, actor })
    return NextResponse.json({ labels })
  },
)
