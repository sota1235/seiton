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
  // api/internal/: slack-app が呼ぶ Internal API。セッション Cookie を持たないため、
  // ここを通すと /login へリダイレクトされて一切呼べなくなる。認証は各ルートの
  // withInternalAuth（共有シークレット + サーバー側で決める組織）が行う。
  // このディレクトリに置くルートは必ず withInternalAuth で包むこと
  //（src/app/api/internal/internal-routes.test.ts が検査する）
  matcher: ['/((?!api/auth|api/health|api/internal/|_next/static|_next/image|favicon.ico).*)'],
}
