import type { SecretManagerServiceClient } from '@google-cloud/secret-manager'
import type { ProjectsClient } from '@google-cloud/resource-manager'
import type { iam_v1 } from '@googleapis/iam'
import type { apikeys_v2 } from '@googleapis/apikeys'
import { logScannerError } from './github-fetch'
// DB 接続の副作用を避けるためサブパスから import する（fetch 層は DB に触れない）
import { LOCATION_TYPE_KEYS } from '@seiton/db/location-type-keys'

export type DiscoveredGCPSecret = {
  name: string
  projectId: string
  locationType: typeof LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER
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

export async function fetchSecretManagerSecrets(
  client: SecretManagerServiceClient,
  projectId: string,
): Promise<DiscoveredGCPSecret[]> {
  try {
    const results: DiscoveredGCPSecret[] = []

    const iterable = client.listSecretsAsync({ parent: `projects/${projectId}` })

    for await (const secret of iterable) {
      const secretName = secret.name?.split('/').pop() ?? ''

      results.push({
        name: secretName,
        projectId,
        locationType: LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER,
        rawMetadata: {
          name: secret.name,
          createTime: secret.createTime ? String(secret.createTime.seconds) : null,
          labels: secret.labels ?? {},
          replication: secret.replication ?? null,
        },
      })
    }

    return results
  } catch (err) {
    logScannerError(`fetching Secret Manager secrets for project ${projectId}`, err)
    return []
  }
}

export async function fetchServiceAccounts(
  iamClient: iam_v1.Iam,
  projectId: string,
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
    logScannerError(`fetching service accounts for project ${projectId}`, err)
    return []
  }
}

export async function fetchServiceAccountKeys(
  iamClient: iam_v1.Iam,
  projectId: string,
  saEmail: string,
  saUniqueId: string | null,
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
    logScannerError(`fetching SA keys for ${saEmail} in project ${projectId}`, err)
    return []
  }
}

export async function fetchOrganizationProjects(
  client: ProjectsClient,
  organizationId: string,
): Promise<Array<{ projectId: string; displayName: string | null }>> {
  try {
    const results: Array<{ projectId: string; displayName: string | null }> = []

    const iterable = client.listProjectsAsync({
      parent: `organizations/${organizationId}`,
    })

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
  } catch (err) {
    logScannerError(`fetching projects for organization ${organizationId}`, err)
    return []
  }
}

export async function fetchAPIKeys(
  apiKeysClient: apikeys_v2.Apikeys,
  projectId: string,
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
    logScannerError(`fetching API keys for project ${projectId}`, err)
    return []
  }
}
