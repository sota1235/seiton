import { NextResponse } from 'next/server'
import { z } from 'zod'
import { saveIssueRules } from '@seiton/db'
import { issueLabelsError, uniqueIssueLabels } from '@seiton/shared'
import { withAuth } from '@/lib/api-auth'
import { issueErrorResponse } from '@/lib/issue-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ id: idSchema })

const bodySchema = z
  .object({
    rules: z
      .array(
        z.object({
          teamId: idSchema.nullable(),
          labels: z.array(z.string()).min(1).refine((labels) => issueLabelsError(labels) === null).transform(uniqueIssueLabels),
        }).strict(),
      )
      .max(500)
      .refine((rules) => new Set(rules.map(({ teamId }) => teamId)).size === rules.length),
  })
  .strict()

/** 作成する Issue に付けるラベルの設定を、まとめて置き換える */
export const PUT = withAuth(
  {
    sessionOnly: true,
    permission: ['integration', 'update'],
    params: paramsSchema,
    body: bodySchema,
    mapError: issueErrorResponse,
  },
  async ({ organizationId, actor, params, body }) => {
    await saveIssueRules({ organizationId, integrationId: params.id, rules: body.rules, actor })
    return NextResponse.json({ rules: body.rules })
  },
)
