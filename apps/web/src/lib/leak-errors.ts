import { NextResponse } from 'next/server'
import { LeakError } from '@seiton/db'

/** 漏洩したキーの操作のエラーを HTTP レスポンスに変換する。該当しなければ null を返す */
export function leakErrorResponse(err: unknown): NextResponse | null {
  return err instanceof LeakError ? NextResponse.json({ error: err.message }, { status: 404 }) : null
}
