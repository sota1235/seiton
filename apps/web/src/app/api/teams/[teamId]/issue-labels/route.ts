import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getTeamIssueLabels, saveTeamIssueLabels } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { idSchema, issueLabelsSchema } from '@/lib/schemas'
import { teamErrorResponse } from '@/lib/team-errors'

const paramsSchema = z.object({ teamId: idSchema })
const bodySchema = z.object({ labels: issueLabelsSchema }).strict()

/** チームの Issue のラベルと、呼び出し元が変更できるかどうか */
export const GET = withAuth(
  { params: paramsSchema, mapError: teamErrorResponse },
  async ({ organizationId, userId, role, params }) =>
    NextResponse.json(await getTeamIssueLabels({ teamId: params.teamId, organizationId, userId, role })),
)

/** このチームが管理するものから作成する Issue に付けるラベルを変える。org admin とチームのメンバーだけができる */
export const PUT = withAuth(
  {
    sessionOnly: true,
    permission: ['team', 'manage_issue_labels'],
    params: paramsSchema,
    body: bodySchema,
    mapError: teamErrorResponse,
  },
  async ({ organizationId, role, actor, params, body: { labels } }) => {
    await saveTeamIssueLabels({ teamId: params.teamId, organizationId, role, labels, actor })
    return NextResponse.json({ labels })
  },
)
