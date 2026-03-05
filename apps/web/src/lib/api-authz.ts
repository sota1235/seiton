import { NextResponse } from 'next/server'
import { hasPermission, type Resource, type Action } from '@seiton/shared'
import type { AuthContext } from './api-auth'

/**
 * 認可チェック。権限があれば null、なければ 403 レスポンスを返す。
 * ハンドラ内で early return パターンで使用する。
 */
export function requirePermission(
  authCtx: AuthContext,
  resource: Resource,
  action: Action,
): NextResponse | null {
  if (hasPermission(authCtx.role, resource, action)) {
    return null
  }
  return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
}
