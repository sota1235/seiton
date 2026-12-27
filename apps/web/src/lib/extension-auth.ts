import { type NextRequest, NextResponse } from 'next/server'
import { EXTENSION_CLIENT_HEADER, EXTENSION_CLIENT_HEADER_VALUE } from '@seiton/shared'
import { withAuth, type AuthContext } from './api-auth'

type RouteContext = { params: Promise<Record<string, string>> }
type AuthedHandler = (req: NextRequest, ctx: RouteContext, authCtx: AuthContext) => Promise<Response>

function getAllowedOrigins(): string[] {
  return (process.env['EXTENSION_ALLOWED_ORIGINS'] ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0)
}

/**
 * Chrome 拡張向け API Route を保護するラッパー。
 * セッション Cookie 認証（withAuth）に加えて CSRF 防御を行う:
 * - Origin ヘッダが EXTENSION_ALLOWED_ORIGINS（chrome-extension://<id> の
 *   カンマ区切りリスト）に完全一致すること
 * - 拡張のみが付与できるカスタムヘッダ x-seiton-client: extension があること
 *   （Web ページからの cross-origin fetch はこのヘッダを付けると CORS preflight が
 *   走り、本サーバーは CORS を一切許可していないため送信できない）
 * - 変更系リクエストは Content-Type: application/json であること
 *
 * CSRF チェックはセッション検証（DB アクセスを伴う）より先に行う
 */
export function withExtensionAuth(handler: AuthedHandler) {
  return async (req: NextRequest, ctx: RouteContext) => {
    const allowedOrigins = getAllowedOrigins()
    if (allowedOrigins.length === 0) {
      console.error('EXTENSION_ALLOWED_ORIGINS is not configured')
      return NextResponse.json({ error: 'Extension API is not configured' }, { status: 500 })
    }

    // どのチェックで拒否したかを code で返す。allowlist 自体は返さないが、
    // クライアントが送った Origin は本人の値なので echo して設定ミスの切り分けに使う
    const origin = req.headers.get('origin')
    if (!origin || !allowedOrigins.includes(origin)) {
      console.warn(`extension auth: origin not allowed: ${origin ?? '(none)'}`)
      return NextResponse.json(
        { error: 'Forbidden', code: 'ORIGIN_NOT_ALLOWED', receivedOrigin: origin },
        { status: 403 },
      )
    }

    if (req.headers.get(EXTENSION_CLIENT_HEADER) !== EXTENSION_CLIENT_HEADER_VALUE) {
      return NextResponse.json({ error: 'Forbidden', code: 'CLIENT_HEADER_MISSING' }, { status: 403 })
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const contentType = req.headers.get('content-type') ?? ''
      if (!contentType.includes('application/json')) {
        return NextResponse.json({ error: 'Unsupported Media Type' }, { status: 415 })
      }
    }

    // 拡張はブラウザのセッションに相乗りするため、API トークンでは呼べないようにする
    const authed = withAuth({ sessionOnly: true }, ({ req: authedReq, ...authCtx }) =>
      handler(authedReq, ctx, authCtx),
    )
    return authed(req, ctx)
  }
}
