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
 * Google Cloud への認証方式（docs/specs/spec-gcp-keyless.md）。
 * - service_account_key: 預かったサービスアカウントキー JSON（従来方式）
 * - impersonation: テナント SA をキーなしで impersonate する（案 B）。
 *   source credentials の解決は gcp-source-auth.ts が ADC で行うため、
 *   デプロイ先（Cloud Run / 将来の AWS + WIF）に依存しない
 */
export type GCPAuthConfig =
  | { authMethod: 'service_account_key'; serviceAccountKeyJson: string }
  | { authMethod: 'impersonation'; serviceAccountEmail: string }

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
}

export async function createGCPClients(config: GCPAuthConfig): Promise<GCPClients> {
  const auth = await createGCPAuth(config)

  // NOTE: 全クライアントに同じ GoogleAuth を渡すこと。gax クライアント
  // （secret-manager / resource-manager）へ渡す場合、gax が同梱する
  // google-auth-library のメジャーが本パッケージの直接依存と一致していないと、
  // 型は as キャストで通せても実行時に認証ヘッダが欠落する
  // （旧 secret-manager v5 = gax v4 で実際に発生した）。バージョンを上げる際は
  // 各クライアントの同梱 google-auth-library が直接依存と揃っていることを確認する
  const secretManager = new SecretManagerServiceClient({ auth })
  const iam = iamApi({ version: 'v1', auth })
  const apiKeys = apikeysApi({ version: 'v2', auth })
  const resourceManager = new ProjectsClient({ auth })
  const folders = new FoldersClient({ auth })

  return { secretManager, iam, apiKeys, resourceManager, folders, auth }
}

async function createGCPAuth(config: GCPAuthConfig): Promise<GoogleAuth<JSONClient>> {
  if (config.authMethod === 'impersonation') {
    const targetPrincipal = normalizeGCPServiceAccountEmail(config.serviceAccountEmail)
    if (!targetPrincipal) {
      // NOTE: 入力値をメッセージに含めない（メール欄に秘密値が誤貼付された場合に
      // ログへ漏れるのを防ぐ。gcp-service-account-key 等の shared 規約と同じ）
      throw new Error(
        'impersonate するサービスアカウントのメールアドレスが不正です（例: name@project.iam.gserviceaccount.com）',
      )
    }
    const sourceClient = await resolveGCPSourceAuthClient()
    // アクセストークン（既定 1 時間）は失効時にクライアントが自動で再取得するため、
    // トークン寿命はスキャン時間の上限にはならない
    const impersonated = new Impersonated({
      sourceClient,
      targetPrincipal,
      targetScopes: [GCP_CLOUD_PLATFORM_SCOPE],
    })
    return new GoogleAuth<JSONClient>({ authClient: impersonated })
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

  return new GoogleAuth<JSONClient>({
    credentials: normalized.credentials,
    scopes: [GCP_CLOUD_PLATFORM_SCOPE],
  })
}
