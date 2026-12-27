import { NextResponse } from 'next/server'
import { z } from 'zod'
import { cancelLeakDismissal, dismissLeak } from '@seiton/db'
import { LEAK_DISMISSAL_NOTE_MAX_LENGTH, LEAK_DISMISSAL_REASONS } from '@seiton/shared'
import { withAuth } from '@/lib/api-auth'
import { leakErrorResponse } from '@/lib/leak-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ leakId: idSchema })

const bodySchema = z.object({
  reason: z.enum(LEAK_DISMISSAL_REASONS),
  note: z
    .string()
    .trim()
    .max(LEAK_DISMISSAL_NOTE_MAX_LENGTH)
    .optional()
    .transform((value) => value || null),
  // 画面に出ていた場所のうち、最後に見つかったものの検出日時
  coveredUntil: z.string().datetime().transform((value) => new Date(value)),
})

// 漏洩を見えなくする操作なので、CI に置いたトークンではなく、画面からだけ行えるようにする
const options = {
  sessionOnly: true,
  permission: ['inventory', 'update'],
  params: paramsSchema,
  mapError: leakErrorResponse,
} as const

/** 漏洩したキーを「対応不要」にする */
export const POST = withAuth({ ...options, body: bodySchema }, async ({ organizationId, actor, params, body }) => {
  await dismissLeak({ organizationId, leakId: params.leakId, ...body, actor })
  return new NextResponse(null, { status: 204 })
})

/** 「対応不要」を取り消し、タスクに戻す */
export const DELETE = withAuth(options, async ({ organizationId, actor, params }) => {
  await cancelLeakDismissal({ organizationId, leakId: params.leakId, actor })
  return new NextResponse(null, { status: 204 })
})
