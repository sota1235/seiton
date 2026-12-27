import { NextResponse } from 'next/server'
import { revokeApiToken } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { apiTokenErrorResponse } from '@/lib/api-token-errors'

/**
 * 呼び出しに使った API トークン自身を失効する。CLI のログアウトと再ログインで使う。
 * ほかのトークンは指定できない（一覧からの失効は /api/settings/api-tokens で、画面からだけ行える）
 */
export const DELETE = withAuth(
  { allowReadToken: true, mapError: apiTokenErrorResponse },
  async ({ organizationId, role, actor, token }) => {
    if (!token) {
      return NextResponse.json({ error: 'API トークンで呼び出してください' }, { status: 400 })
    }
    await revokeApiToken({ tokenId: token.id, organizationId, requesterRole: role, actor })
    return NextResponse.json({ success: true })
  },
)
