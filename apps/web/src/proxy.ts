import { auth } from '@/lib/auth'
import {
  SESSION_CHECK_UNAVAILABLE,
  SESSION_CHECK_UNAVAILABLE_HEADERS,
  SESSION_CHECK_UNAVAILABLE_MESSAGE,
} from '@/lib/session-error'
import { NextResponse } from 'next/server'

/** セッションを確認できなかったときの応答。少し待ってやり直せば通る想定のため 503 にする */
function sessionCheckUnavailableResponse(pathname: string): NextResponse {
  const headers = SESSION_CHECK_UNAVAILABLE_HEADERS
  if (pathname.startsWith('/api/')) {
    return NextResponse.json({ error: SESSION_CHECK_UNAVAILABLE_MESSAGE }, { status: 503, headers })
  }
  return new NextResponse(SESSION_CHECK_UNAVAILABLE_MESSAGE, {
    status: 503,
    headers: { ...headers, 'Content-Type': 'text/plain; charset=utf-8' },
  })
}

export default auth((req) => {
  // セッションを DB と照らし合わせられなかった（DB に接続できない等。src/lib/session-token.ts）。
  // サインイン済みとしては扱わない
  const sessionCheckUnavailable = req.auth?.error === SESSION_CHECK_UNAVAILABLE
  const isLoggedIn = !!req.auth && !sessionCheckUnavailable
  const { pathname } = req.nextUrl

  // /docs: ユーザー向けドキュメント。IAP は通過済みだがログイン・組織所属が
  // 未完了のユーザー（オンボーディング中）でも読めるようにする（docs/spec-user-docs.md §5.1）
  const publicPaths = ['/login', '/docs']
  const isPublic = publicPaths.some((p) => pathname.startsWith(p))

  // ログイン画面へは転送しない。Cookie は有効なままで、サインインし直しても解決しないため。
  // 公開ページ（/login・/docs）は、サインインしていない場合と同じ内容をそのまま返す
  if (sessionCheckUnavailable && !isPublic) {
    return sessionCheckUnavailableResponse(pathname)
  }

  if (!isLoggedIn && !isPublic) {
    const loginUrl = new URL('/login', req.url)
    return NextResponse.redirect(loginUrl)
  }

  if (isLoggedIn && pathname === '/login') {
    return NextResponse.redirect(new URL('/inbox', req.url))
  }
})

export const config = {
  // api/internal/: slack-app が呼ぶ Internal API。セッション Cookie を持たないため、
  // ここを通すと /login へリダイレクトされて一切呼べなくなる。認証は各ルートの
  // withInternalAuth（共有シークレット + サーバー側で決める組織）が行う。
  // このディレクトリに置くルートは必ず withInternalAuth で包むこと
  //（src/app/api/internal/internal-routes.test.ts が検査する）
  matcher: ['/((?!api/auth|api/health|api/internal/|_next/static|_next/image|favicon.ico).*)'],
}
