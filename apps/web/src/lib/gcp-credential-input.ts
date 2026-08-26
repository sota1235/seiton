import { findTenantServiceAccount } from '@seiton/db'
import type { CredentialInput } from './credential-normalization'
import { isKeylessGCPEnabled } from './gcp-tenant-provisioning'

/**
 * キーレス方式（impersonation）の接続で使うテナント SA を、**セッションの組織から**解決する。
 *
 * 接続の作成・認証情報の上書きの両方で必ずこれを通すこと。SA のメールアドレスを
 * クライアントの入力から取らないことが confused deputy 対策の要であり、これにより
 * 他テナントの SA を自分の接続に紐付けることが構造的にできない
 * （docs/spec-gcp-keyless.md §5）。
 *
 * SA の発行自体は接続ダイアログで方式を選んだ時点に
 * POST /api/integrations/gcp/tenant-service-account が済ませている。ここでは
 * 発行済みのものを引くだけで、副作用を持たせない（保存 API が GCP に書き込まないようにする）。
 */
export async function resolveGCPTenantServiceAccountEmail(
  credential: CredentialInput,
  organizationId: string,
): Promise<{ ok: true; email: string | null } | { ok: false; error: string; status: number }> {
  if (credential.type !== 'gcp' || credential.authMethod !== 'impersonation') {
    return { ok: true, email: null }
  }

  if (!isKeylessGCPEnabled()) {
    return {
      ok: false,
      status: 503,
      error: 'この環境ではキーレス連携を利用できません。サービスアカウントキー方式で接続してください。',
    }
  }

  const tenant = await findTenantServiceAccount(organizationId)
  if (!tenant) {
    return {
      ok: false,
      status: 400,
      error: 'テナント用サービスアカウントが発行されていません。接続ダイアログを開き直してください。',
    }
  }

  return { ok: true, email: tenant.email }
}
