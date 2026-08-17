import { NextResponse } from 'next/server'
import { NoteServiceError, NoteTemplateServiceError } from '@seiton/db'
import { managedInventoryErrorResponse } from './managed-inventory'

/**
 * NoteServiceError を HTTP レスポンスに変換する。
 * NoteServiceError でない場合は null を返す（呼び出し側で rethrow する）。
 */
export function noteErrorResponse(err: unknown): NextResponse | null {
  // システムノートのアーカイブ・削除・管理メンバー除外はインテグレーション接続中は 409
  const managedResponse = managedInventoryErrorResponse(err)
  if (managedResponse) return managedResponse

  if (!(err instanceof NoteServiceError)) return null

  switch (err.code) {
    case 'NOT_FOUND':
      return NextResponse.json({ error: 'Not Found' }, { status: 404 })
    case 'FORBIDDEN':
      return NextResponse.json({ error: err.message }, { status: 403 })
    case 'DUPLICATE_TITLE':
    case 'ALREADY_ADMIN':
      return NextResponse.json({ error: err.message }, { status: 409 })
    case 'LAST_ADMIN':
      return NextResponse.json({ error: err.message }, { status: 400 })
    default:
      return null
  }
}

/**
 * NoteTemplateServiceError を HTTP レスポンスに変換する。
 * NoteTemplateServiceError でない場合は null を返す（呼び出し側で rethrow する）。
 */
export function noteTemplateErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof NoteTemplateServiceError)) return null

  switch (err.code) {
    case 'NOT_FOUND':
      return NextResponse.json({ error: 'Not Found' }, { status: 404 })
    case 'DUPLICATE_NAME':
      return NextResponse.json({ error: err.message }, { status: 409 })
    default:
      return null
  }
}
