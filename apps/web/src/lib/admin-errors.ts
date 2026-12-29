import { NextResponse } from 'next/server'
import { AdminServiceError } from '@seiton/db'

/**
 * AdminServiceError（Credential / Location の管理者操作）を HTTP レスポンスに変換する。
 * AdminServiceError でない場合は null を返す（呼び出し側で rethrow する）。
 */
export function adminErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof AdminServiceError)) return null

  switch (err.code) {
    case 'NOT_FOUND':
      return NextResponse.json({ error: 'Not Found' }, { status: 404 })
    case 'ALREADY_ADMIN':
    case 'MANAGED_BY_LABEL':
      return NextResponse.json({ error: err.message }, { status: 409 })
    default:
      return null
  }
}
