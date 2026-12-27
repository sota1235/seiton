import { auth } from '@/lib/auth'
import { NextResponse } from 'next/server'
import { parseApiTokenHeader } from '@seiton/shared/api-token'
import { CLI_AUTHORIZE_PATH, loginRedirectTarget } from '@/lib/login-redirect'

export default auth((req) => {
  const isLoggedIn = !!req.auth
  const { pathname } = req.nextUrl

  // slack-app 専用の Internal API。セッションではなく共有シークレットで認証するため、
  // ログイン画面へリダイレクトせずに通す。検証は各 API の withInternalAuth が行う
  if (pathname.startsWith('/api/internal/')) {
    return
  }

  // CLI のブラウザログインの最後の手順。CLI はまだ認証手段を持たず、コードと PKCE で認証する
  if (pathname === '/api/cli/auth/exchange') {
    return
  }

  // API トークン（CLI）のリクエストはセッションを持たないため、ログイン画面へリダイレクトせずに通す。
  // ここではヘッダの有無しか見ておらず、トークンの検証は各 API の withAuth が行う
  if (pathname.startsWith('/api/') && parseApiTokenHeader(req.headers.get('authorization')) !== null) {
    return
  }

  // /docs: ユーザー向けドキュメント。IAP は通過済みだがログイン・組織所属が
  // 未完了のユーザー（オンボーディング中）でも読めるようにする（docs/specs/spec-user-docs.md §5.1）
  const publicPaths = ['/login', '/docs']
  const isPublic = publicPaths.some((p) => pathname.startsWith(p))

  if (!isLoggedIn && !isPublic) {
    const loginUrl = new URL('/login', req.url)
    // CLI の承認画面は、ログイン後に同じ URL へ戻れないと CLI 側のログインが完了しない
    if (pathname === CLI_AUTHORIZE_PATH) {
      loginUrl.searchParams.set('callbackUrl', `${pathname}${req.nextUrl.search}`)
    }
    return NextResponse.redirect(loginUrl)
  }

  if (isLoggedIn && pathname === '/login') {
    return NextResponse.redirect(
      new URL(loginRedirectTarget(req.nextUrl.searchParams.get('callbackUrl')), req.url),
    )
  }
})

export const config = {
  // api/extension は Chrome 拡張からの fetch 用。未ログイン時に /login へ 307 させず
  // withExtensionAuth が JSON 401 を返せるよう middleware から除外する
  matcher: ['/((?!api/auth|api/health|api/extension|_next/static|_next/image|favicon.ico).*)'],
}
