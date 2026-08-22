import { SecretManagerServiceClient } from '@google-cloud/secret-manager'
import { FoldersClient, ProjectsClient } from '@google-cloud/resource-manager'
import { iam as iamApi, type iam_v1 } from '@googleapis/iam'
import { apikeys as apikeysApi, type apikeys_v2 } from '@googleapis/apikeys'
import { GoogleAuth, Impersonated } from 'google-auth-library'
import {
  SERVICE_ACCOUNT_KEY_ERROR_MESSAGES,
  normalizeServiceAccountKeyJson,
} from '@seiton/shared/gcp-service-account-key'
import { normalizeGCPServiceAccountEmail } from '@seiton/shared/gcp-service-account-email'
import { GCP_CLOUD_PLATFORM_SCOPE, resolveGCPSourceAuthClient } from './gcp-source-auth'

// NOTE: このモジュールは DB に依存しないこと（診断スクリプトが import するため）。
// DB 依存のスキャン処理は gcp.ts に置く

/**
 * Google Cloud への認証方式（docs/spec-gcp-keyless.md）。
 * - service_account_key: 預かったサービスアカウントキー JSON（従来方式）
 * - impersonation: テナント SA をキーなしで impersonate する（案 B）。
 *   source credentials の解決は gcp-source-auth.ts が ADC で行うため、
 *   デプロイ先（Cloud Run / 将来の AWS + WIF）に依存しない
 */
export type GCPAuthConfig =
  | { authMethod: 'service_account_key'; serviceAccountKeyJson: string }
  | { authMethod: 'impersonation'; serviceAccountEmail: string }

/** impersonation で取得するアクセストークンの有効期間（秒）。既定の最大値 */
const IMPERSONATED_TOKEN_LIFETIME_SECONDS = 3600

/**
 * google-auth-library の JSONClient 型（パッケージの index から export されていないため
 * fromJSON の戻り値型から導出する）。gax クライアントの auth オプションが要求する型で、
 * Impersonated もこのユニオンに含まれる
 */
type JSONClient = ReturnType<GoogleAuth['fromJSON']>

export type GCPClients = {
  secretManager: SecretManagerServiceClient
  iam: iam_v1.Iam
  apiKeys: apikeys_v2.Apikeys
  resourceManager: ProjectsClient
  folders: FoldersClient
  /** アクセストークン取得の単体診断用 */
  auth: GoogleAuth<JSONClient>
  /** 正規化済みのキー（追加クライアントの構築用）。impersonation 時はキーが存在しないため null */
  credentials: Record<string, unknown> | null
}

/**
 * @google-cloud/secret-manager の gax は google-auth-library v9 を同梱しており、
 * 本パッケージが使う v10 の GoogleAuth と nominal 型（#private フィールド）が一致しない。
 * ランタイムの API は互換のため、型だけ合わせて渡す
 */
type SecretManagerAuthOption = NonNullable<
  NonNullable<ConstructorParameters<typeof SecretManagerServiceClient>[0]>['auth']
>

export async function createGCPClients(config: GCPAuthConfig): Promise<GCPClients> {
  const { auth, credentials } = await createGCPAuth(config)

  const secretManager = new SecretManagerServiceClient({
    auth: auth as unknown as SecretManagerAuthOption,
  })
  const iam = iamApi({ version: 'v1', auth })
  const apiKeys = apikeysApi({ version: 'v2', auth })
  const resourceManager = new ProjectsClient({ auth })
  const folders = new FoldersClient({ auth })

  return { secretManager, iam, apiKeys, resourceManager, folders, auth, credentials }
}

async function createGCPAuth(
  config: GCPAuthConfig,
): Promise<{ auth: GoogleAuth<JSONClient>; credentials: Record<string, unknown> | null }> {
  if (config.authMethod === 'impersonation') {
    const targetPrincipal = normalizeGCPServiceAccountEmail(config.serviceAccountEmail)
    if (!targetPrincipal) {
      throw new Error(
        `impersonate するサービスアカウントのメールアドレスが不正です: ${config.serviceAccountEmail}`,
      )
    }
    const sourceClient = await resolveGCPSourceAuthClient()
    const impersonated = new Impersonated({
      sourceClient,
      targetPrincipal,
      targetScopes: [GCP_CLOUD_PLATFORM_SCOPE],
      delegates: [],
      lifetime: IMPERSONATED_TOKEN_LIFETIME_SECONDS,
    })
    return { auth: new GoogleAuth<JSONClient>({ authClient: impersonated }), credentials: null }
  }

  // 壊れた鍵をそのままクライアントに渡すと、全ての API 呼び出しが
  // `error:1E08010C:DECODER routines::unsupported` で失敗する。
  // fetch 層はエラーを握りつぶすため「スキャン成功・0 件」になり原因が分からない。
  // ここでパースまで検証して、スキャン自体を失敗させる
  const normalized = normalizeServiceAccountKeyJson(config.serviceAccountKeyJson)
  if (!normalized.ok) {
    throw new Error(
      `Google Cloud のサービスアカウントキーを読み込めません: ${SERVICE_ACCOUNT_KEY_ERROR_MESSAGES[normalized.error]}`,
    )
  }

  const credentials = normalized.credentials
  const auth = new GoogleAuth<JSONClient>({
    credentials,
    scopes: [GCP_CLOUD_PLATFORM_SCOPE],
  })
  return { auth, credentials }
}
