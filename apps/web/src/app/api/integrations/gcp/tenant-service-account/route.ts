import { NextResponse } from 'next/server'
import { withAuth } from '@/lib/api-auth'
import {
  KEYLESS_UNAVAILABLE_MESSAGE,
  TenantProvisioningError,
  provisionTenantServiceAccount,
} from '@/lib/gcp-tenant-provisioning'

/**
 * キーレス連携のテナント SA を発行する（既にあれば再利用）。Anthropic の接続でも同じ SA を使う。
 *
 * 接続ダイアログで「キーレス」を選んだ時点で呼ばれる。返したメールアドレスを、Google Cloud では
 * ユーザーが自組織の IAM に（docs/specs/spec-gcp-keyless.md §4）、Anthropic では一意の ID とともに
 * Claude Console のルールに設定する（docs/specs/spec-anthropic-keyless.md §3）。
 *
 * SA のメールアドレスはセッションの組織から決まり、クライアントからは受け取らない。
 * これにより他テナントの SA を自分の接続に紐付けることが構造的にできない
 * （confused deputy 対策。§5）。
 *
 * GET ではなく POST なのは、副作用（GCP 側の SA 作成）を伴うため。
 */
export const POST = withAuth({ sessionOnly: true, permission: ['integration', 'create'] }, async ({ organizationId }) => {
  try {
    const serviceAccount = await provisionTenantServiceAccount(organizationId)
    return NextResponse.json({ email: serviceAccount.email, uniqueId: serviceAccount.uniqueId })
  } catch (err) {
    if (err instanceof TenantProvisioningError) {
      // キーレス未構成（NOT_CONFIGURED）はフォームがキー方式へ誘導できるよう 503 で返す。
      // エラーコード→ステータスの対応はこの 1 箇所に集約する
      if (err.code === 'NOT_CONFIGURED') {
        return NextResponse.json({ error: KEYLESS_UNAVAILABLE_MESSAGE }, { status: 503 })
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
