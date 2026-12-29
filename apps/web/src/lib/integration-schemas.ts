import { z } from 'zod'
import { PUBLIC_INTEGRATION_CONFIG_KEYS } from '@seiton/credentials-db/public-config'
import { GITHUB_PRIVATE_KEY_MAX_LENGTH } from '@seiton/shared/github-private-key'
import { CLOUDFLARE_API_TOKEN_MAX_LENGTH } from '@seiton/shared/cloudflare-api-token'
import { DEVIN_ORGANIZATION_ID_MAX_LENGTH } from '@seiton/shared/devin-api-key'
import { ONEPASSWORD_SERVICE_ACCOUNT_TOKEN_MAX_LENGTH } from '@seiton/shared/onepassword-service-account-token'
import {
  ANTHROPIC_FEDERATION_RULE_ID_MAX_LENGTH,
  ANTHROPIC_ORGANIZATION_ID_LENGTH,
  AWS_ALL_REGIONS,
  AWS_REGION_MAX,
  AWS_REGION_REGEX,
  ONEPASSWORD_ACCOUNT_URL_ERROR_MESSAGE,
  ONEPASSWORD_ACCOUNT_URL_MAX_LENGTH,
  ONEPASSWORD_DEFAULT_SYNC_TAG,
  ONEPASSWORD_SYNC_TAG_ERROR_MESSAGE,
  ONEPASSWORD_SYNC_TAG_MAX_LENGTH,
  normalizeOnePasswordAccountUrl,
  normalizeOnePasswordSyncTag,
  OWNER_LABEL_KEY_MAX_LENGTH,
} from '@seiton/shared'

/** Google Cloud のプロジェクト ID の最大長（GCP の仕様は 6〜30 文字） */
export const GCP_PROJECT_ID_MAX_LENGTH = 30

/** Google Cloud の組織 ID は数値のみ（例: 123456789012） */
export const GCP_ORGANIZATION_ID_REGEX = /^\d{1,25}$/

/** `owner/repo` の最大長（GitHub の上限は owner が 39 文字、repo が 100 文字） */
export const ISSUE_REPOSITORY_MAX_LENGTH = 140

/** Issue の作成先のリポジトリ（`owner/repo`）。API のパスに入れるため、GitHub で使える文字だけを許す */
export const issueRepositorySchema = z
  .string()
  .trim()
  .max(ISSUE_REPOSITORY_MAX_LENGTH)
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*\/(?!\.{1,2}$)[A-Za-z0-9._-]+$/)

export const ISSUE_REPOSITORY_ERROR_MESSAGE = 'リポジトリは「owner/repo」の形で入力してください。'

/** integrations.display_name のカラム長と一致させること */
export const INTEGRATION_DISPLAY_NAME_MAX = 200

/** インテグレーション表示名スキーマ（前後の空白は落とす） */
export const integrationDisplayNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(INTEGRATION_DISPLAY_NAME_MAX)

/**
 * Google Cloud のスキャン範囲。
 *
 * 従来は organizationId / projectId の 2 つを nullable で受け、「どちらか一方だけを
 * 埋める」という暗黙のルールをサーバ側の実行時チェックに委ねていた。両方埋める・
 * 両方空という不正な組み合わせを型で表現できないため、scope による判別可能ユニオンに
 * して構造的に一方しか持てないようにする（フォームもラジオ選択に対応させる）。
 */
const gcpProjectScopeShape = {
  scope: z.literal('project'),
  projectId: z.string().trim().min(1).max(GCP_PROJECT_ID_MAX_LENGTH),
} as const

const gcpOrganizationScopeShape = {
  scope: z.literal('organization'),
  // 組織 ID は数値のみ（例: 123456789012）
  organizationId: z.string().trim().regex(GCP_ORGANIZATION_ID_REGEX),
} as const

/**
 * Google Cloud の認証方式。
 *
 * - `service_account_key`: 従来どおりサービスアカウントキー JSON を預かる
 * - `impersonation`: キーを預からず、seiton が払い出したテナント SA を
 *   impersonate する（docs/specs/spec-gcp-keyless.md 案 B）
 *
 * impersonation では**テナント SA のメールアドレスをクライアントから受け取らない**。
 * サーバがセッションの組織から解決するため、他テナントの SA を自分の接続に
 * 紐付けることが構造的にできない（confused deputy 対策。§5）
 */
const gcpKeyAuthShape = {
  type: z.literal('gcp'),
  authMethod: z.literal('service_account_key'),
  // NOTE: 長さ上限は normalizeServiceAccountKeyJson（too_long）で検証する。
  // Zod 側にも .max() を置くと先に発火して汎用エラーになり、原因別メッセージが届かない
  serviceAccountKeyJson: z.string().min(1),
} as const

const gcpImpersonationAuthShape = {
  type: z.literal('gcp'),
  authMethod: z.literal('impersonation'),
} as const

/**
 * 認証方式 × スキャン範囲の 4 通りを明示的に列挙する。
 * z.discriminatedUnion のメンバーは ZodObject でなければならず、交差型や
 * 入れ子のユニオンを置けないため、組み合わせを展開している
 */
const gcpCredentialSchema = z.union([
  z.object({ ...gcpKeyAuthShape, ...gcpProjectScopeShape }),
  z.object({ ...gcpKeyAuthShape, ...gcpOrganizationScopeShape }),
  z.object({ ...gcpImpersonationAuthShape, ...gcpProjectScopeShape }),
  z.object({ ...gcpImpersonationAuthShape, ...gcpOrganizationScopeShape }),
])

const githubCredentialSchema = z.object({
  type: z.literal('github'),
  // NOTE: 形式の検証は normalizeCredentialInput で行い、項目別のメッセージを返す
  appId: z.string().min(1),
  privateKey: z.string().min(1).max(GITHUB_PRIVATE_KEY_MAX_LENGTH),
  installationId: z.number().int().positive(),
  method: z.enum(['private_key', 'kms']),
})

const gitHubIssuesCredentialSchema = z.object({
  type: z.literal('github_issues'),
  // NOTE: github と同じく、形式の検証は normalizeCredentialInput で行う
  appId: z.string().min(1),
  privateKey: z.string().min(1).max(GITHUB_PRIVATE_KEY_MAX_LENGTH),
  installationId: z.number().int().positive(),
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

const anthropicAdminApiKeySchema = z.object({
  type: z.literal('anthropic'),
  authMethod: z.literal('admin_api_key').optional(),
  // NOTE: 形式・長さの検証は normalizeAnthropicAdminApiKeyDetailed で行い、原因別メッセージを返す。
  // Zod 側にも .max() を置くと先に発火して汎用エラーになり、too_long のメッセージが届かない
  adminApiKey: z.string().min(1),
})

/** テナント SA のメールアドレスは受け取らない。サーバがセッションの組織から決める（confused deputy 対策） */
const anthropicWorkloadIdentitySchema = z.object({
  type: z.literal('anthropic'),
  authMethod: z.literal('workload_identity'),
  // NOTE: 形式の検証は normalizeCredentialInput で行い、項目別のメッセージを返す
  anthropicOrganizationId: z.string().min(1),
  federationRuleId: z.string().min(1),
})

const anthropicCredentialSchema = z.union([anthropicAdminApiKeySchema, anthropicWorkloadIdentitySchema])

const openaiCredentialSchema = z.object({
  type: z.literal('openai'),
  // NOTE: anthropic と同じ理由で、形式・長さの検証は normalizeOpenAIAdminApiKeyDetailed に任せる
  adminApiKey: z.string().min(1),
})

/**
 * Devin のスキャン範囲。Enterprise 全体か、1 つの組織か。
 * NOTE: 形式・長さの検証は credential-normalization.ts で行い、原因別メッセージを返す
 */
const devinKeyShape = { type: z.literal('devin'), apiKey: z.string().min(1) } as const

const devinCredentialSchema = z.discriminatedUnion('scope', [
  z.object({ ...devinKeyShape, scope: z.literal('organization'), organizationId: z.string().min(1) }),
  z.object({ ...devinKeyShape, scope: z.literal('enterprise') }),
])

/**
 * NOTE: GCP が認証方式 × スキャン範囲の 4 通りに展開されており、`type` の値が
 * 重複するため discriminatedUnion('type') は使えない（同じ discriminator 値を
 * 複数のメンバーに持てない）。type による絞り込みは推論された TS 側の
 * 判別可能ユニオンで効くため、実用上の差はエラーメッセージの粒度のみ
 */
export const credentialSchema = z.union([
  gcpCredentialSchema,
  githubCredentialSchema,
  gitHubIssuesCredentialSchema,
  cloudflareCredentialSchema,
  onepasswordCredentialSchema,
  anthropicCredentialSchema,
  openaiCredentialSchema,
  devinCredentialSchema,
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
    gcpAuthMethod: z.string().nullish(),
    cloudflareAccountId: z.string().nullish(),
    roleArn: z.string().max(2048).nullish(),
    regions: z.union([z.literal(AWS_ALL_REGIONS), z.array(z.string().max(50)).max(AWS_REGION_MAX)]).nullish(),
    onepasswordSyncTag: z.string().max(ONEPASSWORD_SYNC_TAG_MAX_LENGTH).nullish(),
    onepasswordAccountUrl: z.string().max(ONEPASSWORD_ACCOUNT_URL_MAX_LENGTH).nullish(),
    issueRepository: z.string().max(ISSUE_REPOSITORY_MAX_LENGTH).nullish(),
    devinOrganizationId: z.string().max(DEVIN_ORGANIZATION_ID_MAX_LENGTH).nullish(),
    teamLabelKey: z.string().max(OWNER_LABEL_KEY_MAX_LENGTH).nullish(),
    adminLabelKey: z.string().max(OWNER_LABEL_KEY_MAX_LENGTH).nullish(),
    anthropicAuthMethod: z.string().max(50).nullish(),
    anthropicOrganizationId: z.string().max(ANTHROPIC_ORGANIZATION_ID_LENGTH).nullish(),
    anthropicFederationRuleId: z.string().max(ANTHROPIC_FEDERATION_RULE_ID_MAX_LENGTH).nullish(),
  })
  .strict()

/** IAM ロール ARN の形式（例: arn:aws:iam::123456789012:role/seiton-scanner） */
export const AWS_ROLE_ARN_REGEX = /^arn:aws[a-z-]*:iam::\d{12}:role\/[\w+=,.@/-]+$/

/**
 * AWS インテグレーションの接続設定スキーマ。
 * AWS はキーを預からず AssumeRole で連携するため、credential ではなく
 * config（非秘密）としてロール ARN とリージョンを受け取る
 */
export const awsIntegrationConfigSchema = z.object({
  roleArn: z.string().trim().regex(AWS_ROLE_ARN_REGEX),
  regions: z.union([
    z.literal(AWS_ALL_REGIONS),
    z
      .array(z.string().trim().regex(AWS_REGION_REGEX))
      .min(1)
      .max(AWS_REGION_MAX)
      .transform((regions) => [...new Set(regions)]),
  ]),
})

/** awsIntegrationConfigSchema に合わない入力へのエラーメッセージ */
export const AWS_CONFIG_ERROR =
  'AWS の接続設定が不正です。IAM ロール ARN（arn:aws:iam::<アカウントID>:role/<ロール名>）とリージョン（例: ap-northeast-1）を入力してください。リージョンは 1 行に 1 つです。'

const ownerLabelKeySchema = z
  .string()
  .trim()
  .max(OWNER_LABEL_KEY_MAX_LENGTH)
  .nullable()
  .transform((key) => key || null)

/** オーナーチームと管理者を読み取るラベルのキー。空は「自動で設定しない」（ADR 031） */
export const ownerLabelConfigSchema = z
  .object({ teamLabelKey: ownerLabelKeySchema, adminLabelKey: ownerLabelKeySchema })
  .strict()

export const OWNER_LABEL_CONFIG_ERROR = `ラベルのキーは ${OWNER_LABEL_KEY_MAX_LENGTH} 文字以内で入力してください。`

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
