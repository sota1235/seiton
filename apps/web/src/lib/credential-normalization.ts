import type { z } from 'zod'
import {
  SERVICE_ACCOUNT_KEY_ERROR_MESSAGES,
  normalizeServiceAccountKeyJson,
} from '@seiton/shared/gcp-service-account-key'
import {
  GITHUB_PRIVATE_KEY_ERROR_MESSAGES,
  normalizeGitHubAppPrivateKeyDetailed,
} from '@seiton/shared/github-private-key'
import {
  CLOUDFLARE_ACCOUNT_ID_ERROR_MESSAGE,
  CLOUDFLARE_API_TOKEN_ERROR_MESSAGES,
  normalizeCloudflareAccountId,
  normalizeCloudflareApiTokenDetailed,
} from '@seiton/shared/cloudflare-api-token'
import {
  ONEPASSWORD_SERVICE_ACCOUNT_TOKEN_ERROR_MESSAGES,
  normalizeOnePasswordServiceAccountTokenDetailed,
} from '@seiton/shared/onepassword-service-account-token'
import {
  DEVIN_API_KEY_ERROR_MESSAGES,
  DEVIN_ORGANIZATION_ID_ERROR_MESSAGE,
  normalizeDevinApiKeyDetailed,
  normalizeDevinOrganizationId,
} from '@seiton/shared/devin-api-key'
import {
  ANTHROPIC_ADMIN_API_KEY_ERROR_MESSAGES,
  ANTHROPIC_FEDERATION_RULE_ID_ERROR_MESSAGE,
  ANTHROPIC_ORGANIZATION_ID_ERROR_MESSAGE,
  OPENAI_ADMIN_API_KEY_ERROR_MESSAGES,
  normalizeAnthropicAdminApiKeyDetailed,
  normalizeAnthropicFederationRuleId,
  normalizeAnthropicOrganizationId,
  normalizeOpenAIAdminApiKeyDetailed,
} from '@seiton/shared'
import type { CredentialPayload, GCPCredentialPayload } from '@seiton/credentials-db'
import type { credentialSchema } from './integration-schemas'

export type CredentialInput = z.infer<typeof credentialSchema>

export type CredentialNormalizationResult =
  | {
      ok: true
      /** credentials DB に保存する形。入力の形（scope 等）とは別物 */
      credential: CredentialPayload
      /** GCP キーの場合のみ。再パースせずに使えるメタ情報 */
      gcp?: { clientEmail: string; privateKeyId: string | null }
    }
  | { ok: false; error: string }

export type CredentialNormalizationOptions = {
  /**
   * キーレス方式で使うテナント SA のメールアドレス。
   * **クライアントの入力ではなく、呼び出し元がセッションの組織から解決した値**を渡すこと
   * （confused deputy 対策。docs/specs/spec-gcp-keyless.md §5）
   */
  tenantServiceAccountEmail?: string
}

/**
 * App ID は表示用の config に載り、組織のメンバー全員と監査ログから見える。誤って貼られた秘密の値を
 * 残さないよう、数字に限る。Client ID でも GitHub の認証は通るが、受け付けない
 * （Issue 用の接続は、App が作った Issue を App ID で見分ける）
 */
const GITHUB_APP_ID_REGEX = /^\d{1,20}$/
const GITHUB_APP_ID_ERROR_MESSAGE =
  'App ID が不正です。GitHub App の設定画面（General）に表示される数字を入力してください。'

const TENANT_SERVICE_ACCOUNT_MISSING = 'テナント用サービスアカウントが発行されていません。'

/**
 * 入力の scope（判別可能ユニオン）を、保存する payload の
 * organizationId / projectId（どちらか一方が null）に変換する。
 */
function toScanScope(
  input: Extract<CredentialInput, { type: 'gcp' }>,
): Pick<GCPCredentialPayload, 'organizationId' | 'projectId'> {
  return input.scope === 'project'
    ? { organizationId: null, projectId: input.projectId }
    : { organizationId: input.organizationId, projectId: null }
}

/**
 * 保存前の credential 正規化。作成（POST /api/integrations）と更新
 * （PUT /api/integrations/[id]/credential）の両方から呼ぶこと。
 *
 * 壊れた鍵を保存できてしまうと、スキャン実行時まで問題が表面化せず
 * 原因の切り分けが難しくなるため、保存前にパースまで検証する。
 * コピー & ペーストで壊れがちな形（literal な `\n`・改行落ち等）は修復して保存する。
 * エラーメッセージの文言は shared のメッセージマップが単一の情報源。
 */
export function normalizeCredentialInput(
  credential: CredentialInput,
  options: CredentialNormalizationOptions = {},
): CredentialNormalizationResult {
  switch (credential.type) {
    case 'gcp': {
      const scope = toScanScope(credential)

      // キーレス方式はキーを預からない。SA メールは呼び出し元がサーバ側で解決した値のみ使う
      if (credential.authMethod === 'impersonation') {
        const serviceAccountEmail = options.tenantServiceAccountEmail
        if (!serviceAccountEmail) {
          return { ok: false, error: TENANT_SERVICE_ACCOUNT_MISSING }
        }
        return {
          ok: true,
          credential: { type: 'gcp', authMethod: 'impersonation', serviceAccountEmail, ...scope },
        }
      }

      const normalized = normalizeServiceAccountKeyJson(credential.serviceAccountKeyJson)
      if (!normalized.ok) {
        return { ok: false, error: SERVICE_ACCOUNT_KEY_ERROR_MESSAGES[normalized.error] }
      }
      return {
        ok: true,
        credential: {
          type: 'gcp',
          authMethod: 'service_account_key',
          serviceAccountKeyJson: normalized.json,
          ...scope,
        },
        gcp: { clientEmail: normalized.clientEmail, privateKeyId: normalized.privateKeyId },
      }
    }
    case 'github':
    case 'github_issues': {
      const appId = credential.appId.trim()
      if (!GITHUB_APP_ID_REGEX.test(appId)) {
        return { ok: false, error: GITHUB_APP_ID_ERROR_MESSAGE }
      }
      const normalizedKey = normalizeGitHubAppPrivateKeyDetailed(credential.privateKey)
      if (!normalizedKey.ok) {
        return { ok: false, error: GITHUB_PRIVATE_KEY_ERROR_MESSAGES[normalizedKey.error] }
      }
      return { ok: true, credential: { ...credential, appId, privateKey: normalizedKey.pem } }
    }
    case 'cloudflare': {
      const normalizedToken = normalizeCloudflareApiTokenDetailed(credential.apiToken)
      if (!normalizedToken.ok) {
        return { ok: false, error: CLOUDFLARE_API_TOKEN_ERROR_MESSAGES[normalizedToken.error] }
      }
      const accountId = normalizeCloudflareAccountId(credential.accountId)
      if (!accountId) {
        return { ok: false, error: CLOUDFLARE_ACCOUNT_ID_ERROR_MESSAGE }
      }
      return { ok: true, credential: { ...credential, apiToken: normalizedToken.token, accountId } }
    }
    case 'onepassword': {
      const normalizedToken = normalizeOnePasswordServiceAccountTokenDetailed(
        credential.serviceAccountToken,
      )
      if (!normalizedToken.ok) {
        return { ok: false, error: ONEPASSWORD_SERVICE_ACCOUNT_TOKEN_ERROR_MESSAGES[normalizedToken.error] }
      }
      return {
        ok: true,
        credential: { ...credential, serviceAccountToken: normalizedToken.token },
      }
    }
    case 'anthropic': {
      if (credential.authMethod === 'workload_identity') {
        const serviceAccountEmail = options.tenantServiceAccountEmail
        if (!serviceAccountEmail) return { ok: false, error: TENANT_SERVICE_ACCOUNT_MISSING }
        const anthropicOrganizationId = normalizeAnthropicOrganizationId(credential.anthropicOrganizationId)
        if (!anthropicOrganizationId) return { ok: false, error: ANTHROPIC_ORGANIZATION_ID_ERROR_MESSAGE }
        const federationRuleId = normalizeAnthropicFederationRuleId(credential.federationRuleId)
        if (!federationRuleId) return { ok: false, error: ANTHROPIC_FEDERATION_RULE_ID_ERROR_MESSAGE }
        return {
          ok: true,
          credential: {
            type: 'anthropic',
            authMethod: 'workload_identity',
            serviceAccountEmail,
            anthropicOrganizationId,
            federationRuleId,
          },
        }
      }
      const normalizedKey = normalizeAnthropicAdminApiKeyDetailed(credential.adminApiKey)
      if (!normalizedKey.ok) {
        return { ok: false, error: ANTHROPIC_ADMIN_API_KEY_ERROR_MESSAGES[normalizedKey.error] }
      }
      return {
        ok: true,
        credential: { type: 'anthropic', authMethod: 'admin_api_key', adminApiKey: normalizedKey.key },
      }
    }
    case 'openai': {
      const normalizedKey = normalizeOpenAIAdminApiKeyDetailed(credential.adminApiKey)
      if (!normalizedKey.ok) {
        return { ok: false, error: OPENAI_ADMIN_API_KEY_ERROR_MESSAGES[normalizedKey.error] }
      }
      return { ok: true, credential: { ...credential, adminApiKey: normalizedKey.key } }
    }
    case 'devin': {
      const normalizedKey = normalizeDevinApiKeyDetailed(credential.apiKey)
      if (!normalizedKey.ok) {
        return { ok: false, error: DEVIN_API_KEY_ERROR_MESSAGES[normalizedKey.error] }
      }
      let organizationId: string | null = null
      if (credential.scope === 'organization') {
        organizationId = normalizeDevinOrganizationId(credential.organizationId)
        if (!organizationId) return { ok: false, error: DEVIN_ORGANIZATION_ID_ERROR_MESSAGE }
      }
      return { ok: true, credential: { type: 'devin', apiKey: normalizedKey.key, organizationId } }
    }
  }
}
