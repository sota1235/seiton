import { NextResponse } from 'next/server'

// Cloud Run の startup/liveness probe 用。DB接続確認は行わない
// （起動直後にDBが未接続の場合に再起動ループするのを避けるため）
export function GET() {
  return NextResponse.json({ status: 'ok' })
}
