import { createHash, timingSafeEqual } from 'node:crypto'
import { type NextRequest, NextResponse } from 'next/server'
import type { z } from 'zod'
import { runRoute, type RouteContext, type RouteHandler, type RouteInput, type RouteOptions } from './api-route'

export type InternalAuthContext = {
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
 * Internal API が操作する組織を決める環境変数。
 * この web が接続している Slack ワークスペース（SLACK_BOT_TOKEN）に対応する seiton の組織 ID を設定する
 */
export const INTERNAL_API_ORGANIZATION_ENV = 'SLACK_ORGANIZATION_ID'

/** organizations.id（varchar(36)）の上限。これを超える値は設定ミスとして扱う */
const MAX_ORGANIZATION_ID_LENGTH = 36

/**
 * Internal API（slack-app → web）の呼び出し元を検証し、操作対象の組織を決める。
 *
 * - 呼び出し元: Bearer トークンが INTERNAL_API_SECRET と一致すること
 * - 組織: web 側の環境変数 SLACK_ORGANIZATION_ID で固定する。リクエストからは受け取らない
 *
 * 以前は呼び出し側が x-organization-id ヘッダで組織を指定していたため、シークレットを
 * 知っていれば全組織のデータを操作できた。Slack ワークスペースはデプロイごとに 1 つで、
 * 対応する組織も 1 つなので、組織はサーバー側の設定で決める。シークレットが漏れた場合でも、
 * 操作できるのは Slack を接続している 1 組織に限られる。
 *
 * シークレットの比較はタイミングセーフに行い、シークレット自体の強度も起動時ではなく
 * リクエスト時に検証する。
 *
 * NOTE: 呼び出し元の検証は共有シークレットだけで、Google が署名したトークンによる
 * サービスアカウントの確認（CLAUDE.md「サービス間認証」）はアプリ側では行っていない。
 * IAP の内側に置く構成では、slack-app のサービスアカウントだけが IAP を通過できることが
 * 前段の制御になる（docs/spec-web.md §3.8）。
 */
function resolveInternalAuthContext(req: NextRequest): InternalAuthContext | NextResponse {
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

  // 組織の設定は呼び出し元を確認した後に見る（未認証の相手に設定状況を知らせない）
  const organizationId = process.env[INTERNAL_API_ORGANIZATION_ENV]?.trim()
  if (!organizationId || organizationId.length > MAX_ORGANIZATION_ID_LENGTH) {
    console.error(
      `[internal-api-auth] ${INTERNAL_API_ORGANIZATION_ENV} is not set or is not a valid organization ID. ` +
        'Set it to the ID (organizations.id) of the organization that the Slack workspace belongs to.',
    )
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 })
  }

  // 組織はサーバー側の設定だけで決まり、このヘッダで選ぶことはできない。
  // 別の組織を名指しした呼び出しは、意図と違う組織を操作させないよう処理せずに拒否する
  //（旧バージョンの slack-app が、別の組織 ID を設定されたまま接続してきた場合など）
  const requestedOrganizationId = req.headers.get('x-organization-id')
  if (requestedOrganizationId !== null && requestedOrganizationId !== organizationId) {
    console.error(
      '[internal-api-auth] Rejected a request that named a different organization in x-organization-id. ' +
        `The organization is fixed by ${INTERNAL_API_ORGANIZATION_ENV} and cannot be chosen by the caller.`,
    )
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  return { organizationId }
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
    const authCtx = resolveInternalAuthContext(req)
    if (authCtx instanceof NextResponse) return authCtx

    if (typeof optionsOrHandler === 'function') {
      return optionsOrHandler(req, ctx, authCtx)
    }

    // オーバーロードにより options を渡した場合は handler も必ず渡されている
    return runRoute(req, ctx, authCtx, optionsOrHandler, maybeHandler!)
  }
}
