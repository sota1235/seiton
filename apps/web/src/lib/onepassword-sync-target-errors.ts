import { NextResponse } from 'next/server'
import { OnePasswordSyncTargetError } from '@seiton/db'

/**
 * OnePasswordSyncTargetError → HTTP レスポンスの変換。
 * sync-targets の一覧・状態遷移・行削除の各ルートで共通利用する
 * （コード追加・ステータス変更時の同期漏れを防ぐため 1 箇所に集約）。
 * 該当しないエラーなら null を返すので、呼び出し元で rethrow すること。
 */
export function onepasswordSyncTargetErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof OnePasswordSyncTargetError)) return null

  switch (err.code) {
    case 'NOT_FOUND':
      return NextResponse.json({ error: err.message }, { status: 404 })
    case 'INVALID_TRANSITION':
    case 'APPROVED_NOT_DELETABLE':
      return NextResponse.json({ error: err.message, code: err.code }, { status: 409 })
    case 'APPROVED_LIMIT_EXCEEDED':
      return NextResponse.json({ error: err.message, code: err.code }, { status: 400 })
  }
}
