import { NextResponse } from 'next/server'
import { hasPermission, type Permission } from '@seiton/shared'
import type { AuthContext } from './api-auth'

/**
 * 認可チェック。権限があれば null、なければ 403 レスポンスを返す。
 * ハンドラ内で early return パターンで使用する。
 */
export function requirePermission(
  authCtx: AuthContext,
  permission: Permission,
): NextResponse | null {
  if (hasPermission(authCtx.role, permission)) {
    return null
  }
  return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
}
