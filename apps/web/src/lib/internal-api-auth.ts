import { createHash, timingSafeEqual } from 'node:crypto'
import { type NextRequest, NextResponse } from 'next/server'
import type { z } from 'zod'
import { describeError } from '@seiton/shared/describe-error'
import { slackUserIdSchema } from './schemas'
import { resolveSlackMember } from './slack-members'
import { runRoute, type RouteContext, type RouteHandler, type RouteInput, type RouteOptions } from './api-route'

/** Slack で操作した人と、その人が在籍する組織 */
export type InternalAuthContext = {
  userId: string
  organizationId: string
}

type InternalAuthedHandler = (
  req: NextRequest,
  ctx: RouteContext,
  authCtx: InternalAuthContext,
) => Promise<Response>

type AnySchema = z.ZodTypeAny

export type InternalRouteInput<P, B> = RouteInput<InternalAuthContext, P, B>

/**
 * INTERNAL_API_SECRET に要求する最小長。
 * `openssl rand -base64 32` で生成した値（44 文字）を想定している。
 */
export const MIN_INTERNAL_API_SECRET_LENGTH = 32

/**
 * 2 つの文字列をタイミングセーフに比較する。
 *
 * `timingSafeEqual` は長さの異なる Buffer を渡すと例外を投げるため、
 * 一度 SHA-256 で固定長（32 バイト）に潰してから比較する。
 * ダイジェストの比較だけでは理論上長さの情報が漏れないため、
 * 長さの一致確認は比較後に行い、早期リターンを作らない。
 */
function timingSafeCompare(actual: string, expected: string): boolean {
  const actualDigest = createHash('sha256').update(actual, 'utf8').digest()
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest()
  const digestMatches = timingSafeEqual(actualDigest, expectedDigest)
  return digestMatches && actual.length === expected.length
}

/**
 * Internal API の Bearer トークンを検証し、x-slack-user-id ヘッダの人を在籍中のメンバーに解決する。
 * 操作できるのはその人の組織だけで、メンバーでなければ 403 にする（ADR 035）。
 * 開発環境: INTERNAL_API_SECRET 環境変数と Bearer トークンの一致を確認
 * 本番環境: Google-signed ID Token の検証（将来実装）
 *
 * このシークレットが漏れると x-slack-user-id ヘッダ経由で任意のメンバーとして
 * 操作できてしまうため、比較はタイミングセーフに行い、シークレット自体の
 * 強度も起動時ではなくリクエスト時に検証する。
 */
async function resolveInternalAuthContext(req: NextRequest): Promise<InternalAuthContext | NextResponse> {
  const expectedToken = process.env['INTERNAL_API_SECRET']

  // 設定ミスは「常に 401」ではなく 500 として顕在化させる
  if (!expectedToken || expectedToken.length < MIN_INTERNAL_API_SECRET_LENGTH) {
    console.error(
      `[internal-api-auth] INTERNAL_API_SECRET is not set or shorter than ${MIN_INTERNAL_API_SECRET_LENGTH} characters. ` +
        'Generate one with `openssl rand -base64 32`.',
    )
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }

  const authHeader = req.headers.get('authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const token = authHeader.slice(7)

  if (!timingSafeCompare(token, expectedToken)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const slackUserId = slackUserIdSchema.safeParse(req.headers.get('x-slack-user-id'))
  if (!slackUserId.success) {
    return NextResponse.json({ error: 'x-slack-user-id header is required' }, { status: 400 })
  }

  let member
  try {
    member = await resolveSlackMember(slackUserId.data)
  } catch (err) {
    console.error('[internal-api-auth] Failed to look up the Slack user:', describeError(err))
    return NextResponse.json({ error: 'Slack is unavailable', code: 'SLACK_UNAVAILABLE' }, { status: 503 })
  }
  if (!member) {
    return NextResponse.json({ error: 'Forbidden', code: 'NOT_A_MEMBER' }, { status: 403 })
  }
  return member
}

/**
 * Internal API Route を認証で保護するラッパー。
 *
 * - `withInternalAuth(handler)`: 認証のみ行い、ハンドラに `(req, ctx, authCtx)` を渡す
 * - `withInternalAuth(options, handler)`: 認証に加えて params / body の検証・
 *   サービス層エラーの変換をまとめて行い、ハンドラに検証済みの入力を渡す
 */
export function withInternalAuth(handler: InternalAuthedHandler): RouteHandler
export function withInternalAuth<
  P extends AnySchema | undefined = undefined,
  B extends AnySchema | undefined = undefined,
>(
  options: RouteOptions<P, B>,
  handler: (input: InternalRouteInput<P, B>) => Promise<Response>,
): RouteHandler
export function withInternalAuth<
  P extends AnySchema | undefined = undefined,
  B extends AnySchema | undefined = undefined,
>(
  optionsOrHandler: InternalAuthedHandler | RouteOptions<P, B>,
  maybeHandler?: (input: InternalRouteInput<P, B>) => Promise<Response>,
): RouteHandler {
  return async (req: NextRequest, ctx: RouteContext) => {
    const authCtx = await resolveInternalAuthContext(req)
    if (authCtx instanceof NextResponse) return authCtx

    if (typeof optionsOrHandler === 'function') {
      return optionsOrHandler(req, ctx, authCtx)
    }

    // オーバーロードにより options を渡した場合は handler も必ず渡されている
    return runRoute(req, ctx, authCtx, optionsOrHandler, maybeHandler!)
  }
}
