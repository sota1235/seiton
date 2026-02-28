import { type NextRequest, NextResponse } from 'next/server'
import type { UserRole } from '@seiton/shared'
import { auth } from './auth'

export type AuthContext = {
  organizationId: string
  userId: string
  role: UserRole
}

type RouteContext = { params: Promise<Record<string, string>> }
type AuthedHandler = (req: NextRequest, ctx: RouteContext, authCtx: AuthContext) => Promise<Response>

/**
 * API Route を認証で保護するラッパー。
 * セッション Cookie を検証し、organization_id / user_id / role をコンテキストとして注入する。
 */
export function withAuth(handler: AuthedHandler) {
  return async (req: NextRequest, ctx: RouteContext) => {
    const session = await auth()

    if (!session?.user?.organizationId || !session.user.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    return handler(req, ctx, {
      organizationId: session.user.organizationId,
      userId: session.user.id,
      role: session.user.role ?? 'member',
    })
  }
}
