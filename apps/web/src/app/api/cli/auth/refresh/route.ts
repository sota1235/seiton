import { type NextRequest, NextResponse } from 'next/server'
import { refreshCliLogin } from '@seiton/db'
import { tokenErrorResponse } from '@/lib/api-token-errors'
import { cliRefreshSchema } from '@/lib/cli-auth'

/**
 * リフレッシュトークンを、新しいアクセストークンとリフレッシュトークンに引き換える（docs/specs/spec-cli.md §5.6）。
 * アクセストークンが切れた CLI が呼ぶため withAuth を使わず、リフレッシュトークンで認証する
 */
export async function POST(req: NextRequest): Promise<Response> {
  const parsed = cliRefreshSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const result = await refreshCliLogin(parsed.data.refreshToken, parsed.data.attemptId)
  if (!result.ok) return tokenErrorResponse(result.code, 401)
  return NextResponse.json(result.login, { headers: { 'Cache-Control': 'no-store' } })
}
