import { NextResponse } from 'next/server'
import { LocationConfigError } from '@seiton/db'

/**
 * LocationConfigError を HTTP レスポンスに変換する。
 * LocationConfigError でない場合は null を返す（呼び出し側で rethrow する）。
 */
export function locationConfigErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof LocationConfigError)) return null

  switch (err.code) {
    case 'NOT_FOUND':
      return NextResponse.json({ error: err.message }, { status: 404 })
    case 'DUPLICATE':
    case 'IN_USE':
      return NextResponse.json({ error: err.message }, { status: 409 })
    case 'PRESET_IMMUTABLE':
    case 'INACTIVE_SERVICE':
    case 'TENANT_MISMATCH':
      return NextResponse.json({ error: err.message }, { status: 400 })
    default:
      return null
  }
}
