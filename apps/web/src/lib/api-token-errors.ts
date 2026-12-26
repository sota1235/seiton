import { NextResponse } from 'next/server'
import { ApiTokenServiceError } from '@seiton/db'

/** ApiTokenServiceError を HTTP レスポンスに変換する。それ以外は null を返す（呼び出し側で rethrow する） */
export function apiTokenErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof ApiTokenServiceError)) return null

  switch (err.code) {
    case 'NOT_FOUND':
      return NextResponse.json({ error: err.message }, { status: 404 })
    case 'LIMIT_EXCEEDED':
      return NextResponse.json({ error: err.message }, { status: 409 })
    default:
      return null
  }
}
