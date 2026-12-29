import { type NextRequest, NextResponse } from 'next/server'
import { revokeCliLogin } from '@seiton/db'
import { cliRefreshTokenSchema } from '@/lib/cli-auth'

/**
 * CLI のログアウトで、ログインを失効する（docs/specs/spec-cli.md §5.6）。
 * アクセストークンが切れていても呼べるよう、リフレッシュトークンで認証する。
 * すでに使えない値でも、目的は果たせているため成功を返す（RFC 7009 §2.2）
 */
export async function POST(req: NextRequest): Promise<Response> {
  const parsed = cliRefreshTokenSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  await revokeCliLogin(parsed.data.refreshToken)
  return NextResponse.json({ success: true })
}
