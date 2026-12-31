import { NextResponse } from 'next/server'
import type { ExtensionSyncError } from '@seiton/db'

/** ExtensionSyncError の typed エラーコードを HTTP ステータスへ対応付ける */
export function extensionSyncErrorResponse(err: ExtensionSyncError): NextResponse {
  const status = {
    SERVICE_NOT_ACTIVATED: 409,
    KEY_TYPE_NOT_FOUND: 422,
    HINT_REJECTED: 422,
    BATCH_TOO_LARGE: 413,
    DUPLICATE: 409,
    NOT_SYNCED: 409,
    AMBIGUOUS: 409,
  }[err.code]

  return NextResponse.json({ error: err.message, code: err.code }, { status })
}
