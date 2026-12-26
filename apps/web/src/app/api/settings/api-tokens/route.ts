import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createApiToken, listApiTokens } from '@seiton/db'
import {
  API_TOKEN_MAX_EXPIRES_IN_DAYS,
  API_TOKEN_NAME_MAX_LENGTH,
  API_TOKEN_SCOPES,
} from '@seiton/shared'
import { withAuth } from '@/lib/api-auth'
import { apiTokenErrorResponse } from '@/lib/api-token-errors'

const createSchema = z.object({
  name: z.string().trim().min(1).max(API_TOKEN_NAME_MAX_LENGTH),
  scope: z.enum(API_TOKEN_SCOPES),
  expiresInDays: z.number().int().min(1).max(API_TOKEN_MAX_EXPIRES_IN_DAYS),
})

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
  { sessionOnly: true, body: createSchema, mapError: apiTokenErrorResponse },
  async ({ organizationId, actor, body }) => {
    const { token, value } = await createApiToken({ organizationId, actor, ...body })
    return NextResponse.json({ token, value }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
  },
)
