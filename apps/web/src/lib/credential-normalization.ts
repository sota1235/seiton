import type { z } from 'zod'
import {
  SERVICE_ACCOUNT_KEY_ERROR_MESSAGES,
  normalizeServiceAccountKeyJson,
} from '@seiton/shared/gcp-service-account-key'
import {
  GITHUB_PRIVATE_KEY_ERROR_MESSAGES,
  normalizeGitHubAppPrivateKeyDetailed,
} from '@seiton/shared/github-private-key'
import type { credentialSchema } from './integration-schemas'

type CredentialInput = z.infer<typeof credentialSchema>

export type CredentialNormalizationResult =
  | {
      ok: true
      credential: CredentialInput
      /** GCP キーの場合のみ。再パースせずに使えるメタ情報 */
      gcp?: { clientEmail: string; privateKeyId: string | null }
    }
  | { ok: false; error: string }

/**
 * 保存前の credential 正規化。作成（POST /api/integrations）と更新
 * （PUT /api/integrations/[id]/credential）の両方から呼ぶこと。
 *
 * 壊れた鍵を保存できてしまうと、スキャン実行時まで問題が表面化せず
 * 原因の切り分けが難しくなるため、保存前にパースまで検証する。
 * コピー & ペーストで壊れがちな形（literal な `\n`・改行落ち等）は修復して保存する。
 * エラーメッセージの文言は shared のメッセージマップが単一の情報源。
 */
export function normalizeCredentialInput(credential: CredentialInput): CredentialNormalizationResult {
  if (credential.type === 'gcp') {
    const normalized = normalizeServiceAccountKeyJson(credential.serviceAccountKeyJson)
    if (!normalized.ok) {
      return { ok: false, error: SERVICE_ACCOUNT_KEY_ERROR_MESSAGES[normalized.error] }
    }
    return {
      ok: true,
      credential: { ...credential, serviceAccountKeyJson: normalized.json },
      gcp: { clientEmail: normalized.clientEmail, privateKeyId: normalized.privateKeyId },
    }
  }

  const normalizedKey = normalizeGitHubAppPrivateKeyDetailed(credential.privateKey)
  if (!normalizedKey.ok) {
    return { ok: false, error: GITHUB_PRIVATE_KEY_ERROR_MESSAGES[normalizedKey.error] }
  }
  return { ok: true, credential: { ...credential, privateKey: normalizedKey.pem } }
}
