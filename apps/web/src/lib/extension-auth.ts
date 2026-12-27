import { type NextRequest, NextResponse } from 'next/server'
import { DEFAULT_EXTENSION_ID, EXTENSION_CLIENT_HEADER, EXTENSION_CLIENT_HEADER_VALUE } from '@seiton/shared'
import { withAuth, type AuthContext } from './api-auth'

type RouteContext = { params: Promise<Record<string, string>> }
type AuthedHandler = (req: NextRequest, ctx: RouteContext, authCtx: AuthContext) => Promise<Response>

/** 環境変数が未設定（空を含む）なら、配布している拡張だけを許可する */
function getAllowedOrigins(): string[] {
  const configured = (process.env['EXTENSION_ALLOWED_ORIGINS'] ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0)
  return configured.length > 0 ? configured : [`chrome-extension://${DEFAULT_EXTENSION_ID}`]
}

/**
 * Chrome 拡張向け API Route を保護するラッパー。
 * セッション Cookie 認証（withAuth）に加えて CSRF 防御を行う:
 * - Origin ヘッダが許可リストに完全一致すること。既定は配布している拡張のみで、
 *   EXTENSION_ALLOWED_ORIGINS（chrome-extension://<id> のカンマ区切り）で置き換えられる。
 *   Chrome は拡張からの GET に Origin を付けないため、GET / HEAD に限り Origin なしも通す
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
    const isReadOnly = req.method === 'GET' || req.method === 'HEAD'

    // どのチェックで拒否したかを code で返す。allowlist 自体は返さないが、
    // クライアントが送った Origin は本人の値なので echo して設定ミスの切り分けに使う
    const origin = req.headers.get('origin')
    const originAllowed = origin === null ? isReadOnly : allowedOrigins.includes(origin)
    if (!originAllowed) {
      console.warn(`extension auth: origin not allowed: ${origin ?? '(none)'}`)
      return NextResponse.json(
        { error: 'Forbidden', code: 'ORIGIN_NOT_ALLOWED', receivedOrigin: origin },
        { status: 403 },
      )
    }

    if (req.headers.get(EXTENSION_CLIENT_HEADER) !== EXTENSION_CLIENT_HEADER_VALUE) {
      return NextResponse.json({ error: 'Forbidden', code: 'CLIENT_HEADER_MISSING' }, { status: 403 })
    }

    if (!isReadOnly) {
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
