import { type NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { auth } from '@/lib/auth'

const callbackSchema = z.object({
  code: z.string().min(1),
  state: z.string().min(1),
})

type GitHubAppManifestConversion = {
  id: number
  name: string
  slug: string
  pem: string
  webhook_secret: string
}

/**
 * GET /api/integrations/github/setup/callback
 *
 * GitHub App マニフェストフローのコールバック。
 * GitHub がリダイレクトしてくる ?code=xxx&state=xxx を受け取り、
 * code を App 認証情報（app_id, pem, webhook_secret）に交換する。
 *
 * 交換後、認証情報を短命クッキーにセットして完了ページへリダイレクトする。
 * ユーザーは完了ページで認証情報を確認し、環境変数に設定する。
 */
export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.organizationId) {
    return NextResponse.redirect(new URL('/login', req.url))
  }

  const parsed = callbackSchema.safeParse(Object.fromEntries(req.nextUrl.searchParams))
  if (!parsed.success) {
    return NextResponse.redirect(new URL('/integrations?error=invalid_callback', req.url))
  }

  const { code, state } = parsed.data

  // CSRF 検証
  const storedState = req.cookies.get('github_setup_state')?.value
  if (!storedState || storedState !== state) {
    return NextResponse.redirect(new URL('/integrations?error=invalid_state', req.url))
  }

  // code → 認証情報の交換
  const exchangeRes = await fetch(`https://api.github.com/app-manifests/${code}/conversions`, {
    method: 'POST',
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  })

  if (!exchangeRes.ok) {
    console.error('[setup/callback] GitHub API error:', exchangeRes.status, await exchangeRes.text())
    return NextResponse.redirect(new URL('/integrations?error=github_api_failed', req.url))
  }

  const app = (await exchangeRes.json()) as GitHubAppManifestConversion

  // 認証情報を短命クッキーに保存（完了ページで表示後に自然消滅）
  const params = new URLSearchParams({
    app_id: String(app.id),
    app_name: app.name,
    app_slug: app.slug,
  })

  const response = NextResponse.redirect(
    new URL(`/integrations/setup/complete?${params.toString()}`, req.url),
  )

  // state クッキーをクリア
  response.cookies.delete('github_setup_state')

  // PEM と webhook_secret は URL に含めず短命クッキーで渡す（5 分で失効）
  response.cookies.set(
    'github_app_credentials',
    JSON.stringify({ pem: app.pem, webhook_secret: app.webhook_secret }),
    {
      httpOnly: false, // 完了ページの JS で読み取るため
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 300, // 5 分
      path: '/',
    },
  )

  return response
}
