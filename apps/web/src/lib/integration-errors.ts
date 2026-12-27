import { NextResponse } from 'next/server'
import { IntegrationServiceError } from '@seiton/db'

/**
 * IntegrationServiceError を HTTP レスポンスに変換する。
 * IntegrationServiceError でない場合は null を返す（呼び出し側で rethrow する）。
 */
export function integrationErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof IntegrationServiceError)) return null

  switch (err.code) {
    case 'NOT_FOUND':
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    default:
      return null
  }
}
