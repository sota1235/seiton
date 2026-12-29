import { type NextRequest, NextResponse } from 'next/server'
import { parseApiTokenHeader } from '@seiton/shared'
import type { ApiTokenScope, UserRole, Resource, Action } from '@seiton/shared'
import type { z } from 'zod'
import { and, eq, isNull } from 'drizzle-orm'
import { assertValidActor, authenticateApiToken, db, organizations, users, type HumanActor } from '@seiton/db'
import { auth } from './auth'
import { requirePermission } from './api-authz'
import { limitApiToken } from './api-rate-limit'
import { tokenErrorResponse } from './api-token-errors'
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
  /** API トークンで認証された場合のトークン情報。ブラウザのセッションなら null */
  token: { id: string; name: string; scope: ApiTokenScope; expiresAt: Date } | null
}

type AuthedHandler = (req: NextRequest, ctx: RouteContext, authCtx: AuthContext) => Promise<Response>

type AnySchema = z.ZodTypeAny

export type AuthRouteOptions<
  P extends AnySchema | undefined,
  B extends AnySchema | undefined,
> = RouteOptions<P, B> & {
  /** 必要な権限。満たさなければ params / body の検証より先に 403 を返す */
  permission?: readonly [Resource, Action]
  /**
   * ブラウザのセッションでのみ呼べるようにし、API トークンは 403 で拒否する。
   * トークンの発行・失効、ロールやチームの変更、サービス設定、インテグレーションの接続と認証情報など、
   * 画面からのみ行う操作に指定する（docs/specs/spec-cli.md §6.2・§13）。
   * トークンで呼べる変更系ルートは api-token-access.test.ts で一覧管理している
   */
  sessionOnly?: boolean
  /** 用途を限ったスコープのうち、このルートを呼べるもの。書かなければ `read` / `write` のトークンだけが呼べる */
  tokenScope?: Exclude<ApiTokenScope, 'read' | 'write'>
}

export type AuthRouteInput<P, B> = RouteInput<AuthContext, P, B>

type TokenAccess = Pick<AuthRouteOptions<undefined, undefined>, 'sessionOnly' | 'tokenScope'>

/** 知らないスコープは何も呼べない扱いにする */
function isScopeAllowed(scope: ApiTokenScope, method: string, routeScope: TokenAccess['tokenScope']): boolean {
  if (scope === 'write') return true
  if (scope === 'read') return method === 'GET' || method === 'HEAD'
  return scope === routeScope
}

type AuthSubject = Pick<AuthContext, 'organizationId' | 'userId' | 'actor' | 'token'>

/**
 * リクエストの認証方式を判定し、誰の操作かを返す。
 * API トークンのヘッダがあればそれだけで判定し、無効でもセッションにはフォールバックしない
 */
async function resolveAuthSubject(req: NextRequest, access: TokenAccess): Promise<AuthSubject | NextResponse> {
  const tokenValue = parseApiTokenHeader(req.headers.get('authorization'))

  if (tokenValue !== null) {
    const result = await authenticateApiToken(tokenValue)
    if (!result.ok) return tokenErrorResponse(result.code, 401)
    // 拒否されるリクエストを繰り返しても DB に負荷がかかるため、ほかの判定より先に数える
    const limited = limitApiToken(result.token.id, req.method)
    if (limited) return limited
    if (access.sessionOnly) return tokenErrorResponse('TOKEN_NOT_ALLOWED', 403)

    const { id, name, scope, expiresAt, userId, organizationId } = result.token
    // ルートごとの判定漏れを防ぐため、スコープはここで一律に強制する
    if (!isScopeAllowed(scope, req.method, access.tokenScope)) {
      return tokenErrorResponse('TOKEN_SCOPE', 403)
    }

    const actor: HumanActor = { actorType: 'api_token', actorId: userId, apiTokenId: id }
    // 監査ログの書き込みは変更後に行われることがあるため、不正な actor はハンドラより前に落とす
    assertValidActor(actor)
    return { organizationId, userId, actor, token: { id, name, scope, expiresAt } }
  }

  const session = await auth()
  if (!session?.user?.organizationId || !session.user.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  return {
    organizationId: session.user.organizationId,
    userId: session.user.id,
    actor: { actorType: 'user', actorId: session.user.id },
    token: null,
  }
}

/**
 * セッションまたは API トークンを検証し、organization_id / user_id / role を返す。
 * セッションに保持された organizationId が DB 上に存在しない場合（DB リセット等）は
 * 再ログインを促す 401 を返す。
 * role は DB から毎リクエスト取得し、ログイン後の role 変更を即時反映する。
 */
async function resolveAuthContext(req: NextRequest, access: TokenAccess): Promise<AuthContext | NextResponse> {
  const subject = await resolveAuthSubject(req, access)
  if (subject instanceof NextResponse) return subject

  const org = await db.query.organizations.findFirst({
    where: eq(organizations.id, subject.organizationId),
    columns: { id: true },
  })

  if (!org) {
    return NextResponse.json(
      { error: 'Organization not found. Please sign out and sign in again.' },
      { status: 401 },
    )
  }

  const dbUser = await db.query.users.findFirst({
    where: and(
      eq(users.id, subject.userId),
      eq(users.organizationId, subject.organizationId),
      isNull(users.removedAt),
    ),
    columns: { role: true },
  })

  if (!dbUser) {
    return NextResponse.json(
      { error: 'User not found. Please sign out and sign in again.' },
      { status: 401 },
    )
  }

  return { ...subject, role: dbUser.role }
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
    const authCtx = await resolveAuthContext(req, typeof optionsOrHandler === 'function' ? {} : optionsOrHandler)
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
