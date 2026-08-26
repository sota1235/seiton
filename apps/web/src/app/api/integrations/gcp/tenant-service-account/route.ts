import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import {
  TenantProvisioningError,
  isKeylessGCPEnabled,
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

  if (!isKeylessGCPEnabled()) {
    return NextResponse.json(
      { error: 'この環境ではキーレス連携を利用できません。サービスアカウントキー方式で接続してください。' },
      { status: 503 },
    )
  }

  try {
    const serviceAccount = await provisionTenantServiceAccount(authCtx.organizationId)
    return NextResponse.json({ email: serviceAccount.email })
  } catch (err) {
    if (err instanceof TenantProvisioningError) {
      // NOT_CONFIGURED は上で弾いているため、ここに来るのは導出失敗か API 失敗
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
