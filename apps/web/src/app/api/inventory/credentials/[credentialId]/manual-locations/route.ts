import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createManualLocationForCredential } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { idSchema, userIdSchema, locationIdentifierSchema, noteSchema } from '@/lib/schemas'

const paramsSchema = z.object({ credentialId: idSchema })

const postSchema = z.object({
  identifier: locationIdentifierSchema,
  serviceId: idSchema,
  typeId: idSchema,
  note: noteSchema.optional(),
  // 未指定の場合はサービス層で作成者が管理者になる
  adminUserIds: z.array(userIdSchema).max(50).optional(),
})

export const POST = withAuth(async (req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'create')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { credentialId } = parsedParams.data

  const body = await req.json()
  const parsed = postSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    // Location 作成と紐付けはサービス層で 1 トランザクションとして実行される
    const location = await createManualLocationForCredential({
      organizationId,
      credentialId,
      identifier: parsed.data.identifier,
      serviceId: parsed.data.serviceId,
      typeId: parsed.data.typeId,
      note: parsed.data.note,
      adminUserIds: parsed.data.adminUserIds,
      createdByUserId: userId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ location }, { status: 201 })
  } catch (err) {
    // 紐付け先 Credential が見つからない場合はパス上のリソース不在なので 404 のまま
    const errorResponse = credentialErrorResponse(err)
    if (errorResponse) return errorResponse
    throw err
  }
})
