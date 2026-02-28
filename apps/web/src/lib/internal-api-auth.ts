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
 * Internal API Route を認証で保護するラッパー。
 * 開発環境: INTERNAL_API_SECRET 環境変数と Bearer トークンの一致を確認
 * 本番環境: Google-signed ID Token の検証（将来実装）
 */
export function withInternalAuth(handler: InternalAuthedHandler) {
  return async (req: NextRequest, ctx: RouteContext) => {
    const authHeader = req.headers.get('authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const token = authHeader.slice(7)
    const expectedToken = process.env['INTERNAL_API_SECRET']

    if (!expectedToken || token !== expectedToken) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const organizationId = req.headers.get('x-organization-id')
    if (!organizationId) {
      return NextResponse.json({ error: 'x-organization-id header is required' }, { status: 400 })
    }

    return handler(req, ctx, { organizationId })
  }
}
