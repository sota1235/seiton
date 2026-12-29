import type { SecretManagerServiceClient } from '@google-cloud/secret-manager'
import type { FoldersClient, ProjectsClient } from '@google-cloud/resource-manager'
import type { iam_v1 } from '@googleapis/iam'
import type { apikeys_v2 } from '@googleapis/apikeys'
import { logScannerError } from './scanner-error'
import type { ScanLogCollector } from './scan-log-collector'
// DB 接続の副作用を避けるためサブパスから import する（fetch 層は DB に触れない）
import { LOCATION_TYPE_KEYS } from '@seiton/db/location-type-keys'

export type DiscoveredGCPSecret = {
  name: string
  projectId: string
  locationType: typeof LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER
  labels: Record<string, string>
  /** 自由な文字列を書けるため保存しない。オーナーチームと管理者を決めるためだけに使う */
  annotations: Record<string, string>
  rawMetadata: Record<string, unknown>
}

export type DiscoveredServiceAccountKey = {
  keyId: string
  serviceAccountEmail: string
  serviceAccountUniqueId: string | null
  projectId: string
  rawMetadata: Record<string, unknown>
}

export type DiscoveredAPIKey = {
  keyId: string
  displayName: string | null
  projectId: string
  rawMetadata: Record<string, unknown>
}

/**
 * Secret Manager のシークレットを列挙する。
 *
 * NOTE: 他の fetch と異なりエラーを握りつぶさず throw する。シークレットは
 * identity_locations の soft-delete 判定に使われるため、取得失敗を「0 件」として
 * 返すと該当プロジェクトの既存 location が誤って削除される。プロジェクト単位の
 * 失敗の許容は呼び出し側（discoverGCPResources）で行う。
 */
export async function fetchSecretManagerSecrets(
  client: SecretManagerServiceClient,
  projectId: string,
): Promise<DiscoveredGCPSecret[]> {
  const results: DiscoveredGCPSecret[] = []

  const iterable = client.listSecretsAsync({ parent: `projects/${projectId}` })

  for await (const secret of iterable) {
    const secretName = secret.name?.split('/').pop() ?? ''

    results.push({
      name: secretName,
      projectId,
      locationType: LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER,
      labels: secret.labels ?? {},
      annotations: secret.annotations ?? {},
      rawMetadata: {
        name: secret.name,
        createTime: secret.createTime ? String(secret.createTime.seconds) : null,
        labels: secret.labels ?? {},
        replication: secret.replication ?? null,
      },
    })
  }

  return results
}

export async function fetchServiceAccounts(
  iamClient: iam_v1.Iam,
  projectId: string,
  collector?: ScanLogCollector,
  /** 取得失敗を呼び出し側へ通知する（SA キーの消失判定をスキップする根拠） */
  onFailure?: () => void,
): Promise<Array<{ email: string; displayName: string | null; uniqueId: string | null }>> {
  try {
    const results: Array<{ email: string; displayName: string | null; uniqueId: string | null }> = []
    let pageToken: string | null = null

    while (true) {
      const params: { name: string; pageSize: number; pageToken?: string } = {
        name: `projects/${projectId}`,
        pageSize: 100,
      }
      if (pageToken) {
        params.pageToken = pageToken
      }

      const response = await iamClient.projects.serviceAccounts.list(params)

      const data = response as { data: { accounts?: Array<{ email?: string | null; displayName?: string | null; uniqueId?: string | null }>; nextPageToken?: string | null } }

      for (const account of data.data.accounts ?? []) {
        if (account.email) {
          results.push({
            email: account.email,
            displayName: account.displayName ?? null,
            uniqueId: account.uniqueId ?? null,
          })
        }
      }

      pageToken = data.data.nextPageToken ?? null
      if (!pageToken) break
    }

    return results
  } catch (err) {
    logScannerError(`fetching service accounts for project ${projectId}`, err, collector)
    onFailure?.()
    return []
  }
}

export async function fetchServiceAccountKeys(
  iamClient: iam_v1.Iam,
  projectId: string,
  saEmail: string,
  saUniqueId: string | null,
  collector?: ScanLogCollector,
  /** 取得失敗を呼び出し側へ通知する（SA キーの消失判定をスキップする根拠） */
  onFailure?: () => void,
): Promise<DiscoveredServiceAccountKey[]> {
  try {
    const response = await iamClient.projects.serviceAccounts.keys.list({
      name: `projects/${projectId}/serviceAccounts/${saEmail}`,
      keyTypes: ['USER_MANAGED'],
    })

    const results: DiscoveredServiceAccountKey[] = []

    for (const key of response.data.keys ?? []) {
      // keyId はリソース名の最後のセグメント
      // 例: projects/{project}/serviceAccounts/{sa}/keys/{keyId}
      const keyId = key.name?.split('/').pop() ?? ''

      results.push({
        keyId,
        serviceAccountEmail: saEmail,
        serviceAccountUniqueId: saUniqueId,
        projectId,
        rawMetadata: {
          name: key.name,
          keyAlgorithm: key.keyAlgorithm ?? null,
          keyOrigin: key.keyOrigin ?? null,
          keyType: key.keyType ?? null,
          validAfterTime: key.validAfterTime ?? null,
          validBeforeTime: key.validBeforeTime ?? null,
          disabled: key.disabled ?? false,
        },
      })
    }

    return results
  } catch (err) {
    logScannerError(`fetching SA keys for ${saEmail} in project ${projectId}`, err, collector)
    onFailure?.()
    return []
  }
}

/** 指定した親（organizations/... または folders/...）の直下の ACTIVE なプロジェクトを列挙する */
async function fetchProjectsUnderParent(
  client: ProjectsClient,
  parent: string,
): Promise<Array<{ projectId: string; displayName: string | null }>> {
  const results: Array<{ projectId: string; displayName: string | null }> = []

  const iterable = client.listProjectsAsync({ parent })

  for await (const project of iterable) {
    if (project.state !== 'ACTIVE') {
      continue
    }

    if (!project.projectId) {
      continue
    }

    results.push({
      projectId: project.projectId,
      displayName: project.displayName ?? null,
    })
  }

  return results
}

// フォルダのネストが循環することはないが、異常データや将来の仕様変更で
// 無限再帰しないよう探索の深さに上限を設ける（GCPのフォルダは最大10階層）
const MAX_FOLDER_DEPTH = 10

/** 指定した親の直下の ACTIVE なフォルダ名を列挙する */
async function fetchFoldersUnderParent(client: FoldersClient, parent: string): Promise<string[]> {
  const results: string[] = []
  for await (const folder of client.listFoldersAsync({ parent })) {
    // 削除中のフォルダ配下は listProjectsAsync が返すプロジェクトも削除予定のため辿らない
    if (folder.state !== 'ACTIVE') {
      continue
    }
    if (!folder.name) {
      continue
    }
    results.push(folder.name)
  }
  return results
}

/**
 * 組織直下とフォルダ配下を再帰的にたどり、ACTIVE な全プロジェクトを列挙する。
 *
 * Cloud Resource Manager v3 の projects.list は指定した親の「直下」のプロジェクト
 * しか返さないため、フォルダ配下のプロジェクトは folders.list で親を再帰的に
 * たどって収集する必要がある（組織直下のみの列挙だと、フォルダで整理された
 * プロジェクトがスキャン対象から黙って漏れる）。
 *
 * NOTE: 他の fetch 関数と異なり、エラー時は握りつぶさず throw してスキャン全体を
 * 失敗させる。ここでの失敗を「プロジェクト 0 件」として扱うと、後段の soft-delete が
 * 既存の identity_locations を全件削除してしまい、権限不足や一時エラーが
 * 「スキャン成功・0 件 + データ消失」として現れるため。
 */
export async function fetchOrganizationProjects(
  client: ProjectsClient,
  foldersClient: FoldersClient,
  organizationId: string,
): Promise<Array<{ projectId: string; displayName: string | null }>> {
  const results: Array<{ projectId: string; displayName: string | null }> = []
  // 深さごとに幅優先でたどる。同一レベルの親（兄弟フォルダ）は互いに独立なので
  // レベル単位で並行に取得する（逐次だとフォルダ数に比例して待ち時間が伸びる）
  let level: string[] = [`organizations/${organizationId}`]

  for (let depth = 0; level.length > 0; depth++) {
    const levelResults = await Promise.all(
      level.map(async (parent) => {
        // 同一親に対するプロジェクト列挙とフォルダ列挙も独立なので並行に取得する
        const [projects, folders] = await Promise.all([
          fetchProjectsUnderParent(client, parent),
          depth >= MAX_FOLDER_DEPTH ? Promise.resolve([]) : fetchFoldersUnderParent(foldersClient, parent),
        ])
        return { projects, folders }
      }),
    )

    results.push(...levelResults.flatMap((r) => r.projects))
    level = levelResults.flatMap((r) => r.folders)
  }

  return results
}

export async function fetchAPIKeys(
  apiKeysClient: apikeys_v2.Apikeys,
  projectId: string,
  collector?: ScanLogCollector,
  /** 取得失敗を呼び出し側へ通知する（API キーの消失判定をスキップする根拠） */
  onFailure?: () => void,
): Promise<DiscoveredAPIKey[]> {
  try {
    const results: DiscoveredAPIKey[] = []
    let pageToken: string | null = null

    while (true) {
      const params: { parent: string; pageSize: number; pageToken?: string } = {
        parent: `projects/${projectId}/locations/global`,
        pageSize: 100,
      }
      if (pageToken) {
        params.pageToken = pageToken
      }

      const response = await apiKeysClient.projects.locations.keys.list(params)

      for (const key of response.data.keys ?? []) {
        // keyId は uid フィールド（UUID4）を使用
        const keyId = key.uid ?? key.name?.split('/').pop() ?? ''

        results.push({
          keyId,
          displayName: key.displayName ?? null,
          projectId,
          rawMetadata: {
            name: key.name ?? null,
            uid: key.uid ?? null,
            displayName: key.displayName ?? null,
            createTime: key.createTime ?? null,
            updateTime: key.updateTime ?? null,
            annotations: key.annotations ?? {},
            restrictions: key.restrictions ?? null,
          },
        })
      }

      pageToken = response.data.nextPageToken ?? null
      if (!pageToken) break
    }

    return results
  } catch (err) {
    logScannerError(`fetching API keys for project ${projectId}`, err, collector)
    onFailure?.()
    return []
  }
}
