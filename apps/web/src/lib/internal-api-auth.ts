import { createHash, timingSafeEqual } from 'node:crypto'
import { type NextRequest, NextResponse } from 'next/server'

export type InternalAuthContext = {
  organizationId: string
}

type RouteContext = { params: Promise<Record<string, string>> }
type InternalAuthedHandler = (
  req: NextRequest,
  ctx: RouteContext,
  authCtx: InternalAuthContext,
) => Promise<Response>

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
 * Internal API Route を認証で保護するラッパー。
 * 開発環境: INTERNAL_API_SECRET 環境変数と Bearer トークンの一致を確認
 * 本番環境: Google-signed ID Token の検証（将来実装）
 *
 * このシークレットが漏れると x-organization-id ヘッダ経由で任意組織のデータを
 * 操作できてしまうため、比較はタイミングセーフに行い、シークレット自体の
 * 強度も起動時ではなくリクエスト時に検証する。
 */
export function withInternalAuth(handler: InternalAuthedHandler) {
  return async (req: NextRequest, ctx: RouteContext) => {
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

    const organizationId = req.headers.get('x-organization-id')
    if (!organizationId) {
      return NextResponse.json({ error: 'x-organization-id header is required' }, { status: 400 })
    }

    return handler(req, ctx, { organizationId })
  }
}
