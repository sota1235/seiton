import { NextResponse } from 'next/server'
import { UserServiceError } from '@seiton/db'

/**
 * UserServiceError を HTTP レスポンスに変換する。
 * UserServiceError でない場合は null を返す（呼び出し側で rethrow する）。
 */
export function userErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof UserServiceError)) return null

  switch (err.code) {
    case 'NOT_FOUND':
      return NextResponse.json({ error: 'Not Found' }, { status: 404 })
    case 'SELF_ROLE_CHANGE':
      return NextResponse.json({ error: err.message }, { status: 400 })
    default:
      return null
  }
}
