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
    // リクエスト自体は正しいが、いまの組織の状態では受け付けられない
    //（画面からは、複数の管理者が同時に互いを降格したときにだけ起きる）
    case 'LAST_ADMIN':
      return NextResponse.json({ error: err.message }, { status: 409 })
    default:
      return null
  }
}
