import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getReplacementPreview, replaceCredential, undoCredentialReplacement } from '@seiton/db'
import { hasPermission } from '@seiton/shared'
import { withAuth } from '@/lib/api-auth'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { credentialNameSchema, idSchema, identifierHintSchema } from '@/lib/schemas'

const paramsSchema = z.object({ credentialId: idSchema })

const querySchema = z.object({ successorId: idSchema.optional() })

const bodySchema = z.object({
  // 登録済みの Credential を選ぶか、引き継ぎと同時に登録する
  successor: z.union([
    z.strictObject({ id: idSchema }),
    z.strictObject({ name: credentialNameSchema.optional(), identifierHint: identifierHintSchema.optional() }),
  ]),
  inherit: z.object({
    locations: z.boolean(),
    owners: z.boolean(),
    purpose: z.boolean(),
    sensitivity: z.boolean(),
    notes: z.boolean(),
  }),
  planRevoke: z.boolean(),
})

const options = {
  permission: ['inventory', 'update'],
  params: paramsSchema,
  mapError: credentialErrorResponse,
} as const

/** 新しいキーに引き継ぐ内容を、実行する前に確かめる */
export const GET = withAuth(options, async ({ req, organizationId, userId, role, params }) => {
  const query = querySchema.safeParse(Object.fromEntries(new URL(req.url).searchParams))
  if (!query.success) return NextResponse.json({ error: query.error.flatten() }, { status: 400 })

  const preview = await getReplacementPreview({
    organizationId,
    credentialId: params.credentialId,
    successorId: query.data.successorId,
    requester: { userId, role },
  })
  return NextResponse.json({ preview })
})

/** 古いキー（credentialId）の情報を新しいキーに引き継ぐ */
export const POST = withAuth(
  { ...options, body: bodySchema },
  async ({ organizationId, userId, role, actor, params, body }) => {
    if (!('id' in body.successor) && !hasPermission(role, 'inventory', 'create')) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }
    const result = await replaceCredential({
      ...body,
      organizationId,
      credentialId: params.credentialId,
      requester: { userId, role },
      actor,
    })
    return NextResponse.json(result, { status: 201 })
  },
)

/** 入れ替えの記録を取り消す。引き継いだ値は元に戻さない */
export const DELETE = withAuth(options, async ({ organizationId, actor, params }) => {
  await undoCredentialReplacement({ organizationId, credentialId: params.credentialId, actor })
  return NextResponse.json({ success: true })
})
