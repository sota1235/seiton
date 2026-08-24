import { z } from 'zod'
import { PUBLIC_INTEGRATION_CONFIG_KEYS } from '@seiton/credentials-db/public-config'
import { GITHUB_PRIVATE_KEY_MAX_LENGTH } from '@seiton/shared/github-private-key'
import { CLOUDFLARE_API_TOKEN_MAX_LENGTH } from '@seiton/shared/cloudflare-api-token'
import { ONEPASSWORD_SERVICE_ACCOUNT_TOKEN_MAX_LENGTH } from '@seiton/shared/onepassword-service-account-token'
import {
  ONEPASSWORD_ACCOUNT_URL_ERROR_MESSAGE,
  ONEPASSWORD_ACCOUNT_URL_MAX_LENGTH,
  ONEPASSWORD_DEFAULT_SYNC_TAG,
  ONEPASSWORD_SYNC_TAG_ERROR_MESSAGE,
  ONEPASSWORD_SYNC_TAG_MAX_LENGTH,
  normalizeOnePasswordAccountUrl,
  normalizeOnePasswordSyncTag,
} from '@seiton/shared'

/** integrations.display_name のカラム長と一致させること */
export const INTEGRATION_DISPLAY_NAME_MAX = 200

/** インテグレーション表示名スキーマ（前後の空白は落とす） */
export const integrationDisplayNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(INTEGRATION_DISPLAY_NAME_MAX)

const gcpCredentialSchema = z.object({
  type: z.literal('gcp'),
  // NOTE: 長さ上限は normalizeServiceAccountKeyJson（too_long）で検証する。
  // Zod 側にも .max() を置くと先に発火して汎用エラーになり、原因別メッセージが届かない
  serviceAccountKeyJson: z.string().min(1),
  organizationId: z.string().nullable(),
  projectId: z.string().nullable(),
})

const githubCredentialSchema = z.object({
  type: z.literal('github'),
  appId: z.string().min(1),
  privateKey: z.string().min(1).max(GITHUB_PRIVATE_KEY_MAX_LENGTH),
  installationId: z.number().int().positive(),
  method: z.enum(['private_key', 'kms']),
})

const cloudflareCredentialSchema = z.object({
  type: z.literal('cloudflare'),
  // NOTE: 形式の検証は normalizeCloudflareApiTokenDetailed で行い、原因別メッセージを返す
  apiToken: z.string().min(1).max(CLOUDFLARE_API_TOKEN_MAX_LENGTH),
  accountId: z.string().min(1),
})

/**
 * credential 入力スキーマ（作成・上書きで共通）。
 * 受け取り専用であり、これらの値をレスポンスに含めてはならない。
 */
const onepasswordCredentialSchema = z.object({
  type: z.literal('onepassword'),
  // NOTE: 形式の検証は normalizeOnePasswordServiceAccountTokenDetailed で行い、原因別メッセージを返す
  serviceAccountToken: z.string().min(1).max(ONEPASSWORD_SERVICE_ACCOUNT_TOKEN_MAX_LENGTH),
})

export const credentialSchema = z.discriminatedUnion('type', [
  gcpCredentialSchema,
  githubCredentialSchema,
  cloudflareCredentialSchema,
  onepasswordCredentialSchema,
])

/**
 * integrations.config の入力スキーマ。
 *
 * config は `GET /api/integrations` で組織のメンバー全員にそのまま返るため、
 * 任意のキーを受け付けてはならない（呼び出し元が秘密情報を書き込めてしまう）。
 * 保存してよいのは credential から抽出される非秘密の表示用情報のみなので、
 * `PUBLIC_INTEGRATION_CONFIG_KEYS` と同じキーだけを許可し strict で弾く。
 * キーの同期は integration-schemas.test.ts で検証する。
 */
export const integrationConfigSchema = z
  .object({
    appId: z.union([z.string(), z.number()]).nullish(),
    installationId: z.union([z.string(), z.number()]).nullish(),
    clientEmail: z.string().nullish(),
    clientId: z.string().nullish(),
    projectId: z.string().nullish(),
    gcpOrganizationId: z.string().nullish(),
    cloudflareAccountId: z.string().nullish(),
    roleArn: z.string().max(2048).nullish(),
    region: z.string().max(50).nullish(),
    onepasswordSyncTag: z.string().max(ONEPASSWORD_SYNC_TAG_MAX_LENGTH).nullish(),
    onepasswordAccountUrl: z.string().max(ONEPASSWORD_ACCOUNT_URL_MAX_LENGTH).nullish(),
  })
  .strict()

/** IAM ロール ARN の形式（例: arn:aws:iam::123456789012:role/seiton-scanner） */
export const AWS_ROLE_ARN_REGEX = /^arn:aws[a-z-]*:iam::\d{12}:role\/[\w+=,.@/-]+$/

/** AWS リージョンコードの形式（例: ap-northeast-1, us-gov-west-1） */
export const AWS_REGION_REGEX = /^[a-z]{2}(-[a-z]+)+-\d$/

/**
 * AWS インテグレーションの接続設定スキーマ。
 * AWS はキーを預からず AssumeRole で連携するため、credential ではなく
 * config（非秘密）としてロール ARN とリージョンを受け取る
 */
export const awsIntegrationConfigSchema = z.object({
  roleArn: z.string().trim().regex(AWS_ROLE_ARN_REGEX),
  region: z.string().trim().regex(AWS_REGION_REGEX),
})

/** integrationConfigSchema と許可リストのキーが一致していることを検証するために公開する */
export const INTEGRATION_CONFIG_ALLOWED_KEYS = PUBLIC_INTEGRATION_CONFIG_KEYS

/**
 * 1Password インテグレーションの接続設定を検証・正規化する。
 * 同期タグは未入力なら既定値（`seiton`）、アカウント URL は https のオリジンに
 * 正規化する（未入力は null）。作成（POST）と設定変更（PATCH）で共通利用する
 */
export function normalizeOnePasswordIntegrationConfig(config: Record<string, unknown>):
  | { ok: true; config: { onepasswordSyncTag: string; onepasswordAccountUrl: string | null } }
  | { ok: false; error: string } {
  const rawTag = config['onepasswordSyncTag']
  const rawAccountUrl = config['onepasswordAccountUrl']

  let syncTag: string = ONEPASSWORD_DEFAULT_SYNC_TAG
  if (rawTag !== undefined && rawTag !== null && rawTag !== '') {
    if (typeof rawTag !== 'string') return { ok: false, error: ONEPASSWORD_SYNC_TAG_ERROR_MESSAGE }
    const normalizedTag = normalizeOnePasswordSyncTag(rawTag)
    if (!normalizedTag) return { ok: false, error: ONEPASSWORD_SYNC_TAG_ERROR_MESSAGE }
    syncTag = normalizedTag
  }

  let accountUrl: string | null = null
  if (rawAccountUrl !== undefined && rawAccountUrl !== null && rawAccountUrl !== '') {
    if (typeof rawAccountUrl !== 'string') {
      return { ok: false, error: ONEPASSWORD_ACCOUNT_URL_ERROR_MESSAGE }
    }
    accountUrl = normalizeOnePasswordAccountUrl(rawAccountUrl)
    if (!accountUrl) return { ok: false, error: ONEPASSWORD_ACCOUNT_URL_ERROR_MESSAGE }
  }

  return { ok: true, config: { onepasswordSyncTag: syncTag, onepasswordAccountUrl: accountUrl } }
}
