import { SecretManagerServiceClient } from '@google-cloud/secret-manager'
import { FoldersClient, ProjectsClient } from '@google-cloud/resource-manager'
import { iam as iamApi, auth as googleAuth, type iam_v1 } from '@googleapis/iam'
import { apikeys as apikeysApi, type apikeys_v2 } from '@googleapis/apikeys'
import {
  SERVICE_ACCOUNT_KEY_ERROR_MESSAGES,
  normalizeServiceAccountKeyJson,
} from '@seiton/shared/gcp-service-account-key'

// NOTE: このモジュールは DB に依存しないこと（診断スクリプトが import するため）。
// DB 依存のスキャン処理は gcp.ts に置く

export type GCPClients = {
  secretManager: SecretManagerServiceClient
  iam: iam_v1.Iam
  apiKeys: apikeys_v2.Apikeys
  resourceManager: ProjectsClient
  folders: FoldersClient
  /** アクセストークン取得の単体診断用 */
  auth: InstanceType<typeof googleAuth.GoogleAuth>
  /** 正規化済みのキー（追加クライアントの構築用） */
  credentials: Record<string, unknown>
}

export function createGCPClients(serviceAccountKeyJson: string): GCPClients {
  // 壊れた鍵をそのままクライアントに渡すと、全ての API 呼び出しが
  // `error:1E08010C:DECODER routines::unsupported` で失敗する。
  // fetch 層はエラーを握りつぶすため「スキャン成功・0 件」になり原因が分からない。
  // ここでパースまで検証して、スキャン自体を失敗させる
  const normalized = normalizeServiceAccountKeyJson(serviceAccountKeyJson)
  if (!normalized.ok) {
    throw new Error(
      `Google Cloud のサービスアカウントキーを読み込めません: ${SERVICE_ACCOUNT_KEY_ERROR_MESSAGES[normalized.error]}`,
    )
  }

  const credentials = normalized.credentials

  const secretManager = new SecretManagerServiceClient({ credentials })

  const auth = new googleAuth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
  })
  const iam = iamApi({ version: 'v1', auth })
  const apiKeys = apikeysApi({ version: 'v2', auth })

  const resourceManager = new ProjectsClient({ credentials })
  const folders = new FoldersClient({ credentials })

  return { secretManager, iam, apiKeys, resourceManager, folders, auth, credentials }
}
