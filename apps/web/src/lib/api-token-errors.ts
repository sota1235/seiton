import { NextResponse } from 'next/server'
import { ApiTokenServiceError } from '@seiton/db'
import type { ApiTokenErrorCode } from '@seiton/shared'

const TOKEN_ERROR_MESSAGES: Record<ApiTokenErrorCode, string> = {
  TOKEN_INVALID: 'Invalid API token',
  TOKEN_EXPIRED: 'API token has expired',
  TOKEN_REVOKED: 'API token has been revoked',
  TOKEN_REUSED: 'This login was revoked because an old refresh token was used again',
  TOKEN_SCOPE: 'The scope of this API token does not allow this request',
  TOKEN_NOT_ALLOWED: 'API tokens cannot be used for this endpoint',
}

/** API トークン起因の拒否。クライアントが次の行動を決められるよう `code` を付ける */
export function tokenErrorResponse(code: ApiTokenErrorCode, status: 401 | 403): NextResponse {
  return NextResponse.json({ error: TOKEN_ERROR_MESSAGES[code], code }, { status })
}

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
