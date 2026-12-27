import { NextResponse } from 'next/server'
import { createCliAuthCode } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { apiTokenErrorResponse } from '@/lib/api-token-errors'
import { codeChallengeSchema } from '@/lib/cli-auth'
import { apiTokenInputSchema } from '@/lib/schemas'

const bodySchema = apiTokenInputSchema.extend({ codeChallenge: codeChallengeSchema })

/** CLI のログインを承認し、CLI に渡す一度きりのコードを返す（docs/specs/spec-cli.md §5.4） */
export const POST = withAuth(
  { sessionOnly: true, body: bodySchema, mapError: apiTokenErrorResponse },
  async ({ organizationId, actor, body }) => {
    const code = await createCliAuthCode({ organizationId, actor, ...body })
    return NextResponse.json({ code }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
  },
)
