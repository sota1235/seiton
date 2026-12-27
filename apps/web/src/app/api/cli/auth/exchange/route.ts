import { type NextRequest, NextResponse } from 'next/server'
import { CliAuthCodeError, exchangeCliAuthCode } from '@seiton/db'
import { apiTokenErrorResponse } from '@/lib/api-token-errors'
import { cliExchangeSchema } from '@/lib/cli-auth'

/**
 * コードを API トークンに交換する（docs/specs/spec-cli.md §5.4）。
 * 呼び出し元の CLI はまだ認証手段を持たないため withAuth を使わず、コードと PKCE で認証する。
 * トークンの値はこのレスポンスにだけ含まれる
 */
export async function POST(req: NextRequest): Promise<Response> {
  const parsed = cliExchangeSchema.safeParse(await req.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const { token, value } = await exchangeCliAuthCode(parsed.data)
    return NextResponse.json({ token, value }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    if (err instanceof CliAuthCodeError) {
      return NextResponse.json({ error: err.message, code: 'INVALID_CODE' }, { status: 400 })
    }
    const res = apiTokenErrorResponse(err)
    if (res) return res
    throw err
  }
}
