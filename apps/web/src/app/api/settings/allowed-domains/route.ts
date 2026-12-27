import { NextResponse } from 'next/server'
import { z } from 'zod'
import { OrganizationServiceError, updateAllowedDomains } from '@seiton/db'
import { parseAllowedDomains } from '@seiton/shared'
import { withAuth } from '@/lib/api-auth'

const bodySchema = z.object({ domains: z.array(z.string().max(300)).max(100) })

function mapError(err: unknown): NextResponse | null {
  if (!(err instanceof OrganizationServiceError)) return null
  return NextResponse.json({ error: err.message, code: err.code }, { status: 409 })
}

/** 招待なしで組織に入れるドメインを置き換える。入れる人を広げる操作なので、API トークンからは変更できない */
export const PUT = withAuth(
  { sessionOnly: true, permission: ['settings', 'update'], body: bodySchema, mapError },
  async ({ organizationId, actor, body }) => {
    const parsed = parseAllowedDomains(body.domains)
    if ('error' in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 })
    await updateAllowedDomains({ organizationId, actor, domains: parsed.domains })
    return NextResponse.json({ domains: parsed.domains })
  },
)
