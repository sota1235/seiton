import { type NextRequest, NextResponse } from 'next/server'
import type { UserRole } from '@seiton/shared'
import { eq } from 'drizzle-orm'
import { db, organizations, users, type HumanActor } from '@seiton/db'
import { auth } from './auth'

export type AuthContext = {
  organizationId: string
  userId: string
  role: UserRole
  /**
   * 監査ログに記録する操作者。認証方式（セッション / 将来の API トークン）を知っているのは
   * このラッパーだけなので、ここで組み立てて Route Handler は `actor` をそのままサービスに渡す
   */
  actor: HumanActor
}

type RouteContext = { params: Promise<Record<string, string>> }
type AuthedHandler = (req: NextRequest, ctx: RouteContext, authCtx: AuthContext) => Promise<Response>

/**
 * API Route を認証で保護するラッパー。
 * セッション Cookie を検証し、organization_id / user_id / role をコンテキストとして注入する。
 * セッションに保持された organizationId が DB 上に存在しない場合（DB リセット等）は
 * 再ログインを促す 401 を返す。
 * role は DB から毎リクエスト取得し、ログイン後の role 変更を即時反映する。
 */
export function withAuth(handler: AuthedHandler) {
  return async (req: NextRequest, ctx: RouteContext) => {
    const session = await auth()

    if (!session?.user?.organizationId || !session.user.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const org = await db.query.organizations.findFirst({
      where: eq(organizations.id, session.user.organizationId),
      columns: { id: true },
    })

    if (!org) {
      return NextResponse.json(
        { error: 'Organization not found. Please sign out and sign in again.' },
        { status: 401 },
      )
    }

    const dbUser = await db.query.users.findFirst({
      where: eq(users.id, session.user.id),
      columns: { role: true },
    })

    if (!dbUser) {
      return NextResponse.json(
        { error: 'User not found. Please sign out and sign in again.' },
        { status: 401 },
      )
    }

    return handler(req, ctx, {
      organizationId: session.user.organizationId,
      userId: session.user.id,
      role: dbUser.role,
      actor: { actorType: 'user', actorId: session.user.id },
    })
  }
}
