import { type NextRequest, NextResponse } from 'next/server'
import type { UserRole, Resource, Action } from '@seiton/shared'
import type { z } from 'zod'
import { eq } from 'drizzle-orm'
import { db, organizations, users, type HumanActor } from '@seiton/db'
import { auth } from './auth'
import { requirePermission } from './api-authz'
import { runRoute, type RouteContext, type RouteHandler, type RouteInput, type RouteOptions } from './api-route'

export type AuthContext = {
  organizationId: string
  userId: string
  role: UserRole
  /**
   * 監査ログに記録する操作者。認証方式を知っているのはこのラッパーだけなので、
   * ここで組み立て、Route Handler はそのままサービスに渡す
   */
  actor: HumanActor
}

type AuthedHandler = (req: NextRequest, ctx: RouteContext, authCtx: AuthContext) => Promise<Response>

type AnySchema = z.ZodTypeAny

export type AuthRouteOptions<
  P extends AnySchema | undefined,
  B extends AnySchema | undefined,
> = RouteOptions<P, B> & {
  /** 必要な権限。満たさなければ params / body の検証より先に 403 を返す */
  permission?: readonly [Resource, Action]
}

export type AuthRouteInput<P, B> = RouteInput<AuthContext, P, B>

/**
 * セッションを検証し、organization_id / user_id / role を返す。
 * セッションに保持された organizationId が DB 上に存在しない場合（DB リセット等）は
 * 再ログインを促す 401 を返す。
 * role は DB から毎リクエスト取得し、ログイン後の role 変更を即時反映する。
 */
async function resolveAuthContext(): Promise<AuthContext | NextResponse> {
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

  return {
    organizationId: session.user.organizationId,
    userId: session.user.id,
    role: dbUser.role,
    actor: { actorType: 'user', actorId: session.user.id },
  }
}

/**
 * API Route を認証で保護するラッパー。
 *
 * - `withAuth(handler)`: 認証のみ行い、ハンドラに `(req, ctx, authCtx)` を渡す
 * - `withAuth(options, handler)`: 認証に加えて権限チェック・params / body の検証・
 *   サービス層エラーの変換をまとめて行い、ハンドラに検証済みの入力を渡す
 */
export function withAuth(handler: AuthedHandler): RouteHandler
export function withAuth<
  P extends AnySchema | undefined = undefined,
  B extends AnySchema | undefined = undefined,
>(
  options: AuthRouteOptions<P, B>,
  handler: (input: AuthRouteInput<P, B>) => Promise<Response>,
): RouteHandler
export function withAuth<
  P extends AnySchema | undefined = undefined,
  B extends AnySchema | undefined = undefined,
>(
  optionsOrHandler: AuthedHandler | AuthRouteOptions<P, B>,
  maybeHandler?: (input: AuthRouteInput<P, B>) => Promise<Response>,
): RouteHandler {
  return async (req: NextRequest, ctx: RouteContext) => {
    const authCtx = await resolveAuthContext()
    if (authCtx instanceof NextResponse) return authCtx

    if (typeof optionsOrHandler === 'function') {
      return optionsOrHandler(req, ctx, authCtx)
    }

    const options = optionsOrHandler
    if (options.permission) {
      const forbidden = requirePermission(authCtx, ...options.permission)
      if (forbidden) return forbidden
    }

    // オーバーロードにより options を渡した場合は handler も必ず渡されている
    return runRoute(req, ctx, authCtx, options, maybeHandler!)
  }
}
