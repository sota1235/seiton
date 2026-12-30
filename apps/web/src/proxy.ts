import { withSession } from '@/lib/auth'
import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server'
import { parseApiTokenHeader } from '@seiton/shared/api-token'
import { decideDemoRequest, isDemoMode } from '@/lib/demo-mode'
import { decidePageAccess } from '@/lib/page-access'
import { CLI_AUTHORIZE_PATH, loginRedirectTarget } from '@/lib/login-redirect'

const authProxy = withSession((req) => {
  const { pathname } = req.nextUrl
  const decision = decidePageAccess({
    pathname,
    isLoggedIn: !!req.auth,
    hasApiToken: parseApiTokenHeader(req.headers.get('authorization')) !== null,
  })

  switch (decision) {
    case 'pass':
      return
    case 'redirect_to_login': {
      const loginUrl = new URL('/login', req.url)
      // CLI の承認画面は、ログイン後に同じ URL へ戻れないと CLI 側のログインが完了しない
      if (pathname === CLI_AUTHORIZE_PATH) {
        loginUrl.searchParams.set('callbackUrl', `${pathname}${req.nextUrl.search}`)
      }
      return NextResponse.redirect(loginUrl)
    }
    case 'redirect_from_login':
      return NextResponse.redirect(
        new URL(loginRedirectTarget(req.nextUrl.searchParams.get('callbackUrl')), req.url),
      )
  }
})

/** デモモードでは、ログインを求めない代わりに読み取り以外を拒否する（docs/specs/spec-demo.md §3） */
function demoProxy(req: NextRequest): NextResponse {
  const decision = decideDemoRequest(req.method, req.nextUrl.pathname)
  switch (decision.type) {
    case 'reject':
      return NextResponse.json({ error: decision.message, code: 'DEMO_READ_ONLY' }, { status: 403 })
    case 'redirect':
      return NextResponse.redirect(new URL(decision.path, req.url))
    case 'allow':
      return NextResponse.next()
  }
}

export default function proxy(req: NextRequest, event: NextFetchEvent) {
  // matcher で除外するとデモの書き込み拒否も素通りするため、除外せずにここで分ける
  if (isDemoMode()) return demoProxy(req)
  // Chrome 拡張用の API。/login へ転送せず、withExtensionAuth が JSON の 401 を返す
  if (req.nextUrl.pathname.startsWith('/api/extension/')) return NextResponse.next()
  // authProxy の型は Route Handler としての呼び出しも兼ねるため、第 2 引数の型だけ合わせる
  return authProxy(req, event as never)
}

export const config = {
  // アイコンは、ログイン前の画面と公開しているドキュメントでも読み込む
  matcher: ['/((?!api/auth|api/health|_next/static|_next/image|favicon.ico|icon\\.svg$|apple-icon\\.png$).*)'],
}
