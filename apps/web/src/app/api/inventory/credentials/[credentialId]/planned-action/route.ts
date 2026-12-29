import { NextResponse } from 'next/server'
import { z } from 'zod'
import { setCredentialPlannedAction } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { idSchema } from '@/lib/schemas'
import { secretInputResponse } from '@/lib/secret-input'

const paramsSchema = z.object({ credentialId: idSchema })
const bodySchema = z.object({
  // null で宣言を取り消す
  plannedAction: z.enum(['revoke']).nullable(),
  // 廃止予定の理由メモ。省略 = 変更しない。空文字は null（メモなし）として扱う。
  // 上限は identity_credentials.planned_action_note（varchar(500)）と同値
  note: z.string().max(500).nullable().optional(),
})

/** 廃止予定の宣言を設定・解除する（spec-inventory-lifecycle.md §5 #1） */
export const POST = withAuth(
  { permission: ['inventory', 'update'], params: paramsSchema, mapError: credentialErrorResponse },
  async ({ organizationId, actor, params, req }) => {
    // JSON でない body も 400 'Bad Request' に揃えるため、body の検証は options に寄せず手書きのまま
    const parsedBody = bodySchema.safeParse(await req.json().catch(() => null))
    if (!parsedBody.success) {
      return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
    }
    const rejected = secretInputResponse(parsedBody.data)
    if (rejected) return rejected

    await setCredentialPlannedAction({
      credentialId: params.credentialId,
      organizationId,
      plannedAction: parsedBody.data.plannedAction,
      ...(parsedBody.data.note !== undefined
        ? { note: parsedBody.data.note?.trim() ? parsedBody.data.note.trim() : null }
        : {}),
      actor,
    })
    return NextResponse.json({ success: true })
  },
)
