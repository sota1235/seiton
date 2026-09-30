import { auth } from '@/lib/auth'
import { NextResponse } from 'next/server'

export default auth((req) => {
  const isLoggedIn = !!req.auth
  const { pathname } = req.nextUrl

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
  // api/extension は Chrome 拡張からの fetch 用。未ログイン時に /login へ 307 させず
  // withExtensionAuth が JSON 401 を返せるよう middleware から除外する
  matcher: ['/((?!api/auth|api/health|api/extension|_next/static|_next/image|favicon.ico).*)'],
}
