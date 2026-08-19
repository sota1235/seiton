import { SecretManagerServiceClient } from '@google-cloud/secret-manager'
import { FoldersClient, ProjectsClient } from '@google-cloud/resource-manager'
import { iam as iamApi, auth as googleAuth, type iam_v1 } from '@googleapis/iam'
import { apikeys as apikeysApi, type apikeys_v2 } from '@googleapis/apikeys'
import { createId } from '@paralleldrive/cuid2'
import { and, eq, notInArray, isNull } from 'drizzle-orm'
import { db, identityLocations, identityCredentials, integrations, resolveServiceKeyType, autoActivateForIntegration, resolveLocationType, LOCATION_TYPE_KEYS } from '@seiton/db'
import { readGCPCredential } from '@seiton/credentials-db/reader'
import {
  SERVICE_ACCOUNT_KEY_ERROR_MESSAGES,
  normalizeServiceAccountKeyJson,
} from '@seiton/shared/gcp-service-account-key'
import {
  type DiscoveredGCPSecret,
  type DiscoveredServiceAccountKey,
  type DiscoveredAPIKey,
  fetchSecretManagerSecrets,
  fetchServiceAccounts,
  fetchServiceAccountKeys,
  fetchOrganizationProjects,
  fetchAPIKeys,
} from './gcp-fetch'
import { buildLocationConfigUrl } from './location-config-url'

// Firebase / Google Service が自動作成する API Key の displayName 一覧
// TODO: 将来的にはスキャン設定で除外のオン/オフを切り替えられるようにする
const FIREBASE_AUTO_CREATED_API_KEY_NAMES: ReadonlySet<string> = new Set([
  'Browser key (auto created by Firebase)',
  'Android key (auto created by Firebase)',
  'iOS key (auto created by Firebase)',
  'Server key (auto created by Firebase)',
  'Browser key (auto created by Google Service)',
  'Android key (auto created by Google Service)',
  'iOS key (auto created by Google Service)',
  'Server key (auto created by Google Service)',
])

export function isFirebaseAutoCreatedAPIKey(apiKey: DiscoveredAPIKey): boolean {
  return apiKey.displayName !== null && FIREBASE_AUTO_CREATED_API_KEY_NAMES.has(apiKey.displayName)
}

type GCPClients = {
  secretManager: SecretManagerServiceClient
  iam: iam_v1.Iam
  apiKeys: apikeys_v2.Apikeys
  resourceManager: ProjectsClient
  folders: FoldersClient
}

type DiscoveryResult = {
  secrets: DiscoveredGCPSecret[]
  serviceAccountKeys: DiscoveredServiceAccountKey[]
  apiKeys: DiscoveredAPIKey[]
}

type ScanResult = {
  found: number
  created: number
  updated: number
  deleted: number
  credentialsCreated: number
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

  const credentials = JSON.parse(normalized.json) as Record<string, unknown>

  const secretManager = new SecretManagerServiceClient({ credentials })

  const auth = new googleAuth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
  })
  const iam = iamApi({ version: 'v1', auth })
  const apiKeys = apikeysApi({ version: 'v2', auth })

  const resourceManager = new ProjectsClient({ credentials })
  const folders = new FoldersClient({ credentials })

  return { secretManager, iam, apiKeys, resourceManager, folders }
}

export async function discoverGCPResources(
  secretManager: SecretManagerServiceClient,
  iam: iam_v1.Iam,
  apiKeysClient: apikeys_v2.Apikeys,
  projectIds: string[],
): Promise<DiscoveryResult> {
  const projectResults = await Promise.all(
    projectIds.map(async (projectId) => {
      const [secrets, serviceAccountList, apiKeys] = await Promise.all([
        fetchSecretManagerSecrets(secretManager, projectId),
        fetchServiceAccounts(iam, projectId),
        fetchAPIKeys(apiKeysClient, projectId),
      ])

      const keyResults = await Promise.all(
        serviceAccountList.map((sa) => fetchServiceAccountKeys(iam, projectId, sa.email, sa.uniqueId)),
      )

      return { secrets, serviceAccountKeys: keyResults.flat(), apiKeys }
    }),
  )

  return {
    secrets: projectResults.flatMap((r) => r.secrets),
    serviceAccountKeys: projectResults.flatMap((r) => r.serviceAccountKeys),
    apiKeys: projectResults.flatMap((r) => r.apiKeys),
  }
}

function extractSetterEmail(labels: Record<string, string> | null | undefined): string | null {
  if (!labels) return null
  return labels['created_by'] ?? labels['owner'] ?? labels['creator'] ?? null
}

export async function scanGCPIntegration(
  integrationId: string,
  organizationId: string,
): Promise<ScanResult> {
  const integration = await db.query.integrations.findFirst({
    where: and(
      eq(integrations.id, integrationId),
      eq(integrations.organizationId, organizationId),
    ),
  })

  if (!integration) {
    throw new Error(`Integration ${integrationId} not found`)
  }

  if (integration.type !== 'gcp') {
    throw new Error(`Integration ${integrationId} is not a Google Cloud integration`)
  }

  const dbCred = await readGCPCredential(integrationId, organizationId)
  if (!dbCred) {
    throw new Error('Google Cloud integration credential is not configured')
  }
  const config = { serviceAccountKeyJson: dbCred.serviceAccountKeyJson, organizationId: dbCred.organizationId, projectId: dbCred.projectId }

  const { secretManager, iam, apiKeys, resourceManager, folders } = createGCPClients(config.serviceAccountKeyJson)

  let projectIds: string[]
  if (config.organizationId) {
    console.log(`[scanner] Scanning Google Cloud organization: ${config.organizationId}`)
    const projects = await fetchOrganizationProjects(resourceManager, folders, config.organizationId)
    projectIds = projects.map((p) => p.projectId)
    console.log(`[scanner] Found ${projectIds.length} active projects in organization`)
    if (projectIds.length === 0) {
      // 早期リターンせず処理を継続する。プロジェクトが全て削除された場合でも
      // 既存の identity_locations を soft-delete する必要があるため
      console.log('[scanner] No active projects found in organization, skipping scan')
    }
  } else if (config.projectId) {
    projectIds = [config.projectId]
  } else {
    throw new Error('Either GCP_ORGANIZATION_ID or GCP_PROJECT_ID must be configured')
  }

  // Google Cloud プリセットサービスを自動有効化（未有効化 or 無効化済みの場合）
  await autoActivateForIntegration(organizationId, 'gcp', {
    actorType: 'system',
    actorId: null,
  })

  // Secret Manager location のタイプを組織の serviceId / typeId に解決する
  const secretManagerType = await resolveLocationType(organizationId, LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER)
  if (!secretManagerType) {
    console.warn('[scanner] Location type "gcp_secret_manager" could not be resolved for this organization, skipping those locations')
  }

  console.log(`[scanner] Scanning Google Cloud integration: ${integration.displayName} (projects: ${projectIds.join(', ')})`)
  const { secrets: discovered, serviceAccountKeys, apiKeys: allAPIKeys } = await discoverGCPResources(secretManager, iam, apiKeys, projectIds)
  const firebaseKeyCount = allAPIKeys.filter(isFirebaseAutoCreatedAPIKey).length
  const discoveredAPIKeys = allAPIKeys.filter((key) => !isFirebaseAutoCreatedAPIKey(key))
  console.log(`[scanner] Discovered ${discovered.length} secrets, ${serviceAccountKeys.length} SA keys, ${discoveredAPIKeys.length} API keys (${firebaseKeyCount} Firebase auto-created keys skipped)`)

  return db.transaction(async (tx) => {
    const result: ScanResult = { found: discovered.length + serviceAccountKeys.length + discoveredAPIKeys.length, created: 0, updated: 0, deleted: 0, credentialsCreated: 0 }
    const seenIdentifiers: string[] = []

    // Secret Manager シークレット処理
    for (const secret of discovered) {
      const identifier = `gcp_secret_manager:${secret.projectId}:${secret.name}`
      // 解決できなかった場合も seen に含め、既存 location が誤って soft-delete されないようにする
      seenIdentifiers.push(identifier)

      if (!secretManagerType) continue

      const setterEmail = extractSetterEmail(
        secret.rawMetadata['labels'] as Record<string, string> | null,
      )

      const path = `${secret.projectId}/${secret.name}`
      // タイプと path から導出できる値のため、既存レコードもスキャンのたびに上書きする
      // （リンク未設定のレコードのバックフィルと、URL 形式変更時の追随を兼ねる）
      const configUrl = buildLocationConfigUrl(LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER, path)

      const existing = await tx.query.identityLocations.findFirst({
        where: and(
          eq(identityLocations.integrationId, integrationId),
          eq(identityLocations.typeId, secretManagerType.typeId),
          eq(identityLocations.identifier, identifier),
        ),
      })

      if (!existing) {
        await tx.insert(identityLocations).values({
          id: createId(),
          organizationId,
          integrationId,
          serviceId: secretManagerType.serviceId,
          typeId: secretManagerType.typeId,
          identifier,
          path,
          configUrl,
          rawMetadata: secret.rawMetadata,
          setterEmail,
          firstDetectedAt: new Date(),
          lastSeenAt: new Date(),
        })
        result.created++
      } else {
        await tx
          .update(identityLocations)
          .set({
            lastSeenAt: new Date(),
            configUrl,
            rawMetadata: secret.rawMetadata,
            setterEmail,
            deletedAt: null,
            updatedAt: new Date(),
          })
          .where(eq(identityLocations.id, existing.id))
        result.updated++
      }
    }

    // SA キー処理: Credential のみ作成（location は作成しない。SA key の実態がどこにあるかはスキャナーでは特定できないため）
    // NOTE: SA キーの Credential は soft-delete の対象外。Google Cloud IAM API でキーが削除されたことを検知しても
    // Credential の削除判断はユーザーが行うべきため、スキャナーでは作成のみ行う
    const gcpSaKeyResolved = await resolveServiceKeyType(organizationId, 'Google Cloud', 'Service Account Key')

    if (gcpSaKeyResolved) {
      for (const saKey of serviceAccountKeys) {
        // SA key ID は Google Cloud Console でも公開表示される識別子であり、シークレット値ではないため全体を格納する
        const identifierHint = saKey.keyId
        const existingCredential = await tx.query.identityCredentials.findFirst({
          where: and(
            eq(identityCredentials.organizationId, organizationId),
            eq(identityCredentials.keyTypeId, gcpSaKeyResolved.keyTypeId),
            eq(identityCredentials.identifierHint, identifierHint),
          ),
        })

        if (!existingCredential) {
          const configUrl = saKey.serviceAccountUniqueId
            ? `https://console.cloud.google.com/iam-admin/serviceaccounts/details/${encodeURIComponent(saKey.serviceAccountUniqueId)}?project=${encodeURIComponent(saKey.projectId)}`
            : `https://console.cloud.google.com/iam-admin/serviceaccounts?project=${encodeURIComponent(saKey.projectId)}`
          await tx.insert(identityCredentials).values({
            id: createId(),
            organizationId,
            serviceId: gcpSaKeyResolved.serviceId,
            keyTypeId: gcpSaKeyResolved.keyTypeId,
            purpose: `Google Cloud Service Account Key for ${saKey.serviceAccountEmail}`,
            permissions: { source: 'scanner', summary: 'service-account' },
            sensitivityLevel: 'high',
            identifierHint,
            configUrl,
            enrichmentSource: 'scanner',
            enrichedBy: null,
          })
          result.credentialsCreated++
        }
      }
    } else {
      console.warn('[scanner] Google Cloud service not activated for this organization, skipping SA key credential creation')
    }

    // API Key 処理: Credential のみ作成（SA Key と同じパターン）
    const gcpApiKeyResolved = await resolveServiceKeyType(organizationId, 'Google Cloud', 'API Key')

    if (gcpApiKeyResolved) {
      for (const apiKey of discoveredAPIKeys) {
        // API Key ID は Google Cloud Console でも公開表示される識別子であり、シークレット値ではないため全体を格納する
        const identifierHint = apiKey.keyId
        const existingCredential = await tx.query.identityCredentials.findFirst({
          where: and(
            eq(identityCredentials.organizationId, organizationId),
            eq(identityCredentials.keyTypeId, gcpApiKeyResolved.keyTypeId),
            eq(identityCredentials.identifierHint, identifierHint),
          ),
        })

        const newPermissions = {
          source: 'scanner',
          summary: 'api-key',
          details: apiKey.rawMetadata.restrictions ?? {},
        }

        const configUrl = `https://console.cloud.google.com/apis/credentials/key/${encodeURIComponent(apiKey.keyId)}?project=${encodeURIComponent(apiKey.projectId)}`

        if (!existingCredential) {
          const displayLabel = apiKey.displayName
            ? `${apiKey.displayName} (${apiKey.projectId})`
            : apiKey.projectId
          await tx.insert(identityCredentials).values({
            id: createId(),
            organizationId,
            serviceId: gcpApiKeyResolved.serviceId,
            keyTypeId: gcpApiKeyResolved.keyTypeId,
            purpose: `Google Cloud API Key: ${displayLabel}`,
            permissions: newPermissions,
            sensitivityLevel: 'high',
            identifierHint,
            configUrl,
            enrichmentSource: 'scanner',
            enrichedBy: null,
          })
          result.credentialsCreated++
        } else {
          // permissions に変更があれば上書き。configUrl が未設定ならバックフィル
          const existingPermissions = existingCredential.permissions as Record<string, unknown> | null
          const permissionsChanged = JSON.stringify(existingPermissions?.details) !== JSON.stringify(newPermissions.details)
          const needsConfigUrlBackfill = !existingCredential.configUrl

          if (permissionsChanged || needsConfigUrlBackfill) {
            await tx
              .update(identityCredentials)
              .set({
                ...(permissionsChanged ? { permissions: newPermissions } : {}),
                ...(needsConfigUrlBackfill ? { configUrl } : {}),
                updatedAt: new Date(),
              })
              .where(eq(identityCredentials.id, existingCredential.id))
          }
        }
      }
    } else {
      console.warn('[scanner] Google Cloud service not activated for this organization, skipping API key credential creation')
    }

    // soft-delete: 今回検出されなかった location を削除
    if (seenIdentifiers.length > 0) {
      const deleted = await tx
        .update(identityLocations)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(identityLocations.integrationId, integrationId),
            isNull(identityLocations.deletedAt),
            notInArray(identityLocations.identifier, seenIdentifiers),
          ),
        )
        .returning()
      result.deleted = deleted.length
    } else {
      const deleted = await tx
        .update(identityLocations)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(identityLocations.integrationId, integrationId),
            isNull(identityLocations.deletedAt),
          ),
        )
        .returning()
      result.deleted = deleted.length
    }

    return result
  })
}
