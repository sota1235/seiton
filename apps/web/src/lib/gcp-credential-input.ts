import { findTenantServiceAccount } from '@seiton/db'
import type { CredentialPayload } from '@seiton/credentials-db'
import { normalizeCredentialInput, type CredentialInput } from './credential-normalization'
import { KEYLESS_GCP_UNAVAILABLE_MESSAGE, isKeylessGCPEnabled } from './gcp-tenant-provisioning'

/**
 * キーレス方式（impersonation）の接続で使うテナント SA を、**セッションの組織から**解決する。
 *
 * 接続の作成・認証情報の上書きの両方で必ずこれを通すこと。SA のメールアドレスを
 * クライアントの入力から取らないことが confused deputy 対策の要であり、これにより
 * 他テナントの SA を自分の接続に紐付けることが構造的にできない
 * （docs/specs/spec-gcp-keyless.md §5）。
 *
 * SA の発行自体は接続ダイアログで方式を選んだ時点に
 * POST /api/integrations/gcp/tenant-service-account が済ませている。ここでは
 * 発行済みのものを引くだけで、副作用を持たせない（保存 API が GCP に書き込まないようにする）。
 *
 * 台帳の行が disabled の場合も弾く。切断で無効化された SA に紐付けて保存できてしまうと、
 * どこも再有効化しないまま全スキャンが GCP 403 で失敗し続けるため。ダイアログを開き直せば
 * 発行 API が enable と台帳の active 化を行うので、その導線を案内する
 */
export async function resolveGCPTenantServiceAccountEmail(
  credential: CredentialInput,
  organizationId: string,
): Promise<{ ok: true; email: string | null } | { ok: false; error: string; status: number }> {
  if (credential.type !== 'gcp' || credential.authMethod !== 'impersonation') {
    return { ok: true, email: null }
  }

  if (!isKeylessGCPEnabled()) {
    return { ok: false, status: 503, error: KEYLESS_GCP_UNAVAILABLE_MESSAGE }
  }

  const tenant = await findTenantServiceAccount(organizationId)
  if (!tenant) {
    return {
      ok: false,
      status: 400,
      error: 'テナント用サービスアカウントが発行されていません。接続ダイアログを開き直してください。',
    }
  }
  if (tenant.status !== 'active') {
    return {
      ok: false,
      status: 400,
      error: 'テナント用サービスアカウントが無効化されています。接続ダイアログを開き直してください。',
    }
  }

  return { ok: true, email: tenant.email }
}

/**
 * credential 入力をテナント SA の解決込みで保存用ペイロードに正規化する。
 *
 * 「resolve を通してから normalize する」ペアは confused deputy 対策として不可分の
 * 手順なので、接続の作成（POST /api/integrations）と認証情報の上書き
 * （PUT /api/integrations/[id]/credential）の両方がこの関数を使い、呼び忘れの
 * 余地をなくす。credential を書き込む API を増やす場合も必ずこれを通すこと
 */
export async function resolveAndNormalizeCredentialInput(
  credential: CredentialInput,
  organizationId: string,
): Promise<
  { ok: true; credential: CredentialPayload } | { ok: false; error: string; status: number }
> {
  const tenantSA = await resolveGCPTenantServiceAccountEmail(credential, organizationId)
  if (!tenantSA.ok) return tenantSA

  const normalized = normalizeCredentialInput(credential, {
    ...(tenantSA.email ? { gcpTenantServiceAccountEmail: tenantSA.email } : {}),
  })
  if (!normalized.ok) {
    return { ok: false, error: normalized.error, status: 400 }
  }
  return { ok: true, credential: normalized.credential }
}
