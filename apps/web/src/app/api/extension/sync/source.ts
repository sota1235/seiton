import { NextResponse } from 'next/server'

/**
 * 本人の分しか表示されないページの source（`notion-pat:<userId>`）が、ログイン中のユーザーのものかを確かめる。
 * 確かめないと、同じ組織のほかの人の同期記録を書き換えられる
 */
export function foreignSourceResponse(source: string, userId: string): NextResponse | null {
  const separator = source.indexOf(':')
  if (separator === -1 || source.slice(separator + 1) === userId) return null
  return NextResponse.json(
    {
      error: 'スキャンしたときと別のユーザーで seiton にログインしています。もう一度スキャンしてください',
      code: 'SOURCE_USER_MISMATCH',
    },
    { status: 403 },
  )
}
