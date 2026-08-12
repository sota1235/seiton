import { NextResponse } from 'next/server'
import { NoteServiceError } from '@seiton/db'

/**
 * NoteServiceError を HTTP レスポンスに変換する。
 * NoteServiceError でない場合は null を返す（呼び出し側で rethrow する）。
 */
export function noteErrorResponse(err: unknown): NextResponse | null {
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
