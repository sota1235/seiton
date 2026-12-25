import { NextResponse } from 'next/server'
import { z } from 'zod'
import { deactivateUser } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { userErrorResponse } from '@/lib/user-errors'
import { toUserResponse } from '@/lib/user-response'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ userId: idSchema })

/**
 * ユーザーを無効化する。無効化されたユーザーはサインインできず、
 * サインイン中のセッションも次のアクセスから使えなくなる
 */
export const POST = withAuth(
  {
    permission: ['user', 'deactivate'],
    params: paramsSchema,
    mapError: userErrorResponse,
  },
  async ({ organizationId, userId, params }) => {
    const user = await deactivateUser({
      targetUserId: params.userId,
      organizationId,
      actorId: userId,
    })

    return NextResponse.json({ user: toUserResponse(user) })
  },
)
