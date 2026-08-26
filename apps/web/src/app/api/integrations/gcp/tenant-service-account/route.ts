import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import {
  KEYLESS_GCP_UNAVAILABLE_MESSAGE,
  TenantProvisioningError,
  provisionTenantServiceAccount,
} from '@/lib/gcp-tenant-provisioning'

/**
 * Google Cloud キーレス連携のテナント SA を発行する（既にあれば再利用）。
 *
 * 接続ダイアログで「キーレス」を選んだ時点で呼ばれ、返したメールアドレスを
 * ユーザーが自組織の IAM に貼り付ける（docs/spec-gcp-keyless.md §4）。
 *
 * SA のメールアドレスはセッションの組織から決まり、クライアントからは受け取らない。
 * これにより他テナントの SA を自分の接続に紐付けることが構造的にできない
 * （confused deputy 対策。§5）。
 *
 * GET ではなく POST なのは、副作用（GCP 側の SA 作成）を伴うため。
 */
export const POST = withAuth(async (_req, _ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'integration', 'create')
  if (forbidden) return forbidden

  try {
    const serviceAccount = await provisionTenantServiceAccount(authCtx.organizationId)
    return NextResponse.json({ email: serviceAccount.email })
  } catch (err) {
    if (err instanceof TenantProvisioningError) {
      // キーレス未構成（NOT_CONFIGURED）はフォームがキー方式へ誘導できるよう 503 で返す。
      // エラーコード→ステータスの対応はこの 1 箇所に集約する
      if (err.code === 'NOT_CONFIGURED') {
        return NextResponse.json({ error: KEYLESS_GCP_UNAVAILABLE_MESSAGE }, { status: 503 })
      }
      const status = err.code === 'INVALID_ORGANIZATION_ID' ? 400 : 502
      return NextResponse.json({ error: err.message }, { status })
    }
    console.error('[integrations] テナント SA の発行に失敗しました', err)
    return NextResponse.json(
      { error: 'テナント用サービスアカウントの発行に失敗しました' },
      { status: 500 },
    )
  }
})
