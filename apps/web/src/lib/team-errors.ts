import { NextResponse } from 'next/server'
import { TeamServiceError } from '@seiton/db'

/**
 * TeamServiceError を HTTP レスポンスに変換する。
 * TeamServiceError でない場合は null を返す（呼び出し側で rethrow する）。
 */
export function teamErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof TeamServiceError)) return null

  switch (err.code) {
    case 'NOT_FOUND':
      return NextResponse.json({ error: 'Not Found' }, { status: 404 })
    case 'DUPLICATE_NAME':
    case 'ALREADY_MEMBER':
      return NextResponse.json({ error: err.message }, { status: 409 })
    default:
      return null
  }
}
