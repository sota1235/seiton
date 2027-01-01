import { NextResponse } from 'next/server'
import { OnePasswordConnectionError } from '@seiton/onepassword'
import { describeError } from '@seiton/shared/describe-error'

/** 1Password への接続確認のエラーを HTTP レスポンスに変換する。該当しなければ null を返す */
export function onepasswordErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof OnePasswordConnectionError)) return null
  // 画面には SDK のエラーを出さないため、原因を調べられるようにログに残す
  console.warn('[integrations] 1Password への接続確認に失敗しました', describeError(err))
  return NextResponse.json({ error: err.message }, { status: err.code === 'INVALID_TOKEN' ? 400 : 502 })
}
