import { type NextRequest, NextResponse } from 'next/server'
import type { UserRole, Resource, Action } from '@seiton/shared'
import type { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { db, organizations, users } from '@seiton/db'
import { auth } from './auth'
import { requirePermission } from './api-authz'
import {
  SESSION_CHECK_UNAVAILABLE,
  SESSION_CHECK_UNAVAILABLE_HEADERS,
  SESSION_CHECK_UNAVAILABLE_MESSAGE,
} from './session-error'
import { runRoute, type RouteContext, type RouteHandler, type RouteInput, type RouteOptions } from './api-route'

export type AuthContext = {
  organizationId: string
  userId: string
  role: UserRole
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
 * サインインの状態を DB で確認できなかったときの応答。サインインし直しても解決しないため、
 * 401 ではなく「時間を置いてやり直す」503 にする
 */
function sessionCheckUnavailableResponse(): NextResponse {
  return NextResponse.json(
    { error: SESSION_CHECK_UNAVAILABLE_MESSAGE },
    { status: 503, headers: SESSION_CHECK_UNAVAILABLE_HEADERS },
  )
}

/**
 * セッションを検証し、organization_id / user_id / role を返す。
 * セッションに保持された organizationId が DB 上に存在しない場合（DB リセット等）は
 * 再ログインを促す 401 を返す。
 * role は DB から毎リクエスト取得し、ログイン後の role 変更を即時反映する。
 * 無効化されたユーザーは 401 にする。
 */
async function resolveAuthContext(): Promise<AuthContext | NextResponse> {
  const session = await auth()

  // セッションを DB と照らし合わせられなかった（session-token.ts）
  if (session?.error === SESSION_CHECK_UNAVAILABLE) return sessionCheckUnavailableResponse()

  if (!session?.user?.organizationId || !session.user.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const { organizationId, id: userId } = session.user
  const organizationWhere = eq(organizations.id, organizationId)
  const userWhere = and(eq(users.id, userId), eq(users.organizationId, organizationId))
  let org: { id: string } | undefined
  let dbUser: { role: UserRole; deactivatedAt: Date | null } | undefined
  try {
    org = await db.query.organizations.findFirst({ where: organizationWhere, columns: { id: true } })
    if (org) {
      dbUser = await db.query.users.findFirst({
        where: userWhere,
        columns: { role: true, deactivatedAt: true },
      })
    }
  } catch (err) {
    // auth() の確認は通ったが、その直後に DB へ届かなくなった場合。例外のまま 500 にせず、
    // セッションを確認できなかったときと同じ応答にする（どちらも待ってやり直せば通る）
    console.error('[api-auth] Failed to load the organization and the user of the session:', err)
    return sessionCheckUnavailableResponse()
  }

  if (!org) {
    return NextResponse.json(
      { error: 'Organization not found. Please sign out and sign in again.' },
      { status: 401 },
    )
  }

  if (!dbUser) {
    return NextResponse.json(
      { error: 'User not found. Please sign out and sign in again.' },
      { status: 401 },
    )
  }

  // 無効化されたユーザーのセッションは auth() の時点で破棄される（session-token.ts）。
  // ここは、その検証を通り抜けた場合でも API を実行させないための二重の確認
  if (dbUser.deactivatedAt) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  return { organizationId, userId, role: dbUser.role }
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
