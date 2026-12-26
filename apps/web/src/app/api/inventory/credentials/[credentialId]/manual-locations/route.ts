import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createManualLocationForCredential } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { idSchema, createManualLocationBodySchema } from '@/lib/schemas'

const paramsSchema = z.object({ credentialId: idSchema })

export const POST = withAuth(
  {
    permission: ['inventory', 'create'],
    params: paramsSchema,
    body: createManualLocationBodySchema,
    // 紐付け先 Credential が見つからない場合はパス上のリソース不在なので 404 のまま
    mapError: credentialErrorResponse,
  },
  async ({ organizationId, userId, params, body }) => {
    // Location 作成と紐付けはサービス層で 1 トランザクションとして実行される
    const location = await createManualLocationForCredential({
      organizationId,
      credentialId: params.credentialId,
      identifier: body.identifier,
      serviceId: body.serviceId,
      typeId: body.typeId,
      note: body.note,
      adminUserIds: body.adminUserIds,
      createdByUserId: userId,
      actorType: 'user',
      actorId: userId,
    })

    return NextResponse.json({ location }, { status: 201 })
  },
)
