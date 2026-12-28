import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withAuth } from '@/lib/api-auth'
import { canSendInputRequests, inputRequestErrorResponse, requestInput } from '@/lib/input-request'
import { idSchema } from '@/lib/schemas'

const bodySchema = z.object({
  locationId: idSchema,
  /** 依頼する相手（seiton のユーザー） */
  userId: idSchema,
})

/** 未紐付けの Location の情報の入力を、Slack の DM で依頼する。人に DM が届くため、画面からだけ呼べる */
export const POST = withAuth(
  { sessionOnly: true, permission: ['inventory', 'update'], body: bodySchema, mapError: inputRequestErrorResponse },
  async ({ organizationId, actor, body }) => {
    if (!canSendInputRequests()) {
      return NextResponse.json({ error: 'Slack が設定されていません' }, { status: 409 })
    }
    const inputRequest = await requestInput({
      organizationId,
      locationId: body.locationId,
      requestedTo: body.userId,
      actor,
    })
    return NextResponse.json({ inputRequest }, { status: 201 })
  },
)
