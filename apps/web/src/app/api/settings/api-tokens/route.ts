import { NextResponse } from 'next/server'
import { createApiToken, listApiTokens } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { apiTokenErrorResponse } from '@/lib/api-token-errors'
import { apiTokenInputSchema } from '@/lib/schemas'

/** 自分の API トークン一覧。admin は `?all=true` で組織内の全件を取得できる */
export const GET = withAuth({ sessionOnly: true }, async ({ organizationId, userId, role, req }) => {
  const all = new URL(req.url).searchParams.get('all') === 'true'
  if (all && role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  const tokens = await listApiTokens({ organizationId, ...(all ? {} : { userId }) })
  return NextResponse.json({ tokens })
})

/** 発行。トークンの値はこのレスポンスにだけ含まれる */
export const POST = withAuth(
  { sessionOnly: true, body: apiTokenInputSchema, mapError: apiTokenErrorResponse },
  async ({ organizationId, actor, body }) => {
    const { token, value } = await createApiToken({ organizationId, actor, ...body })
    return NextResponse.json({ token, value }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
  },
)
