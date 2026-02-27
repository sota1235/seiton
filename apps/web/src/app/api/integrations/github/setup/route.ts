import { type NextRequest, NextResponse } from 'next/server'
import { randomBytes } from 'crypto'
import { auth } from '@/lib/auth'

/**
 * GET /api/integrations/github/setup
 *
 * GitHub App マニフェストフローの起点。
 * CSRF 対策用 state をクッキーにセットし、セットアップページへリダイレクトする。
 * セットアップページにはマニフェスト JSON を含む GitHub 宛 POST フォームを表示する。
 */
export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.organizationId) {
    return NextResponse.redirect(new URL('/login', req.url))
  }

  const state = randomBytes(16).toString('hex')

  const response = NextResponse.redirect(new URL('/integrations/setup', req.url))
  response.cookies.set('github_setup_state', state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 600, // 10 分以内に完了すること
    path: '/',
  })

  return response
}
