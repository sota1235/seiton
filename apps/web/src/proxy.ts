import { auth } from '@/lib/auth'
import { NextResponse } from 'next/server'
import { parseApiTokenHeader } from '@seiton/shared/api-token'

export default auth((req) => {
  const isLoggedIn = !!req.auth
  const { pathname } = req.nextUrl

  // slack-app 専用の Internal API。セッションではなく共有シークレットで認証するため、
  // ログイン画面へリダイレクトせずに通す。検証は各 API の withInternalAuth が行う
  if (pathname.startsWith('/api/internal/')) {
    return
  }

  // API トークン（CLI）のリクエストはセッションを持たないため、ログイン画面へリダイレクトせずに通す。
  // ここではヘッダの有無しか見ておらず、トークンの検証は各 API の withAuth が行う
  if (pathname.startsWith('/api/') && parseApiTokenHeader(req.headers.get('authorization')) !== null) {
    return
  }

  // /docs: ユーザー向けドキュメント。IAP は通過済みだがログイン・組織所属が
  // 未完了のユーザー（オンボーディング中）でも読めるようにする（docs/spec-user-docs.md §5.1）
  const publicPaths = ['/login', '/docs']
  const isPublic = publicPaths.some((p) => pathname.startsWith(p))

  if (!isLoggedIn && !isPublic) {
    const loginUrl = new URL('/login', req.url)
    return NextResponse.redirect(loginUrl)
  }

  if (isLoggedIn && pathname === '/login') {
    return NextResponse.redirect(new URL('/inbox', req.url))
  }
})

export const config = {
  matcher: ['/((?!api/auth|api/health|_next/static|_next/image|favicon.ico).*)'],
}
