import type { SecretManagerServiceClient } from '@google-cloud/secret-manager'
import type { iam_v1 } from '@googleapis/iam'
import type { apikeys_v2 } from '@googleapis/apikeys'
import { createId } from '@paralleldrive/cuid2'
import { and, eq, notInArray, notLike, isNull } from 'drizzle-orm'
import { db, identityLocations, identityCredentials, integrations, resolveServiceKeyType, autoActivateForIntegration, resolveLocationType, LOCATION_TYPE_KEYS } from '@seiton/db'
import { readGCPCredential } from '@seiton/credentials-db/reader'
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
import { createGCPClients } from './gcp-clients'

export { createGCPClients } from './gcp-clients'
import { logScannerError } from './github-fetch'
import { createScanLogCollector, type ScanLogCollector } from './scan-log-collector'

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

type DiscoveryResult = {
  secrets: DiscoveredGCPSecret[]
  serviceAccountKeys: DiscoveredServiceAccountKey[]
  apiKeys: DiscoveredAPIKey[]
  /** Secret Manager の取得に失敗したプロジェクト。soft-delete の対象から除外する */
  secretFetchFailedProjectIds: string[]
  /** 失敗したプロジェクトと原因。scan_log_entries の警告に含める */
  secretFetchFailures: { projectId: string; message: string }[]
}

type ScanResult = {
  found: number
  created: number
  updated: number
  deleted: number
  credentialsCreated: number
}

export async function discoverGCPResources(
  secretManager: SecretManagerServiceClient,
  iam: iam_v1.Iam,
  apiKeysClient: apikeys_v2.Apikeys,
  projectIds: string[],
): Promise<DiscoveryResult> {
  const projectResults = await Promise.all(
    projectIds.map(async (projectId) => {
      // シークレットの取得失敗は「そのプロジェクトの状態が見えない」であって
      // 「シークレットが 0 件」ではない。soft-delete の誤削除を防ぐため区別して返す
      const fetchSecrets = async (): Promise<{ secrets: DiscoveredGCPSecret[]; failed: boolean; errorMessage: string | null }> => {
        try {
          return { secrets: await fetchSecretManagerSecrets(secretManager, projectId), failed: false, errorMessage: null }
        } catch (err) {
          logScannerError(`fetching Secret Manager secrets for project ${projectId}`, err)
          return { secrets: [], failed: true, errorMessage: err instanceof Error ? err.message : String(err) }
        }
      }

      const [secretsResult, serviceAccountList, apiKeys] = await Promise.all([
        fetchSecrets(),
        fetchServiceAccounts(iam, projectId),
        fetchAPIKeys(apiKeysClient, projectId),
      ])

      const keyResults = await Promise.all(
        serviceAccountList.map((sa) => fetchServiceAccountKeys(iam, projectId, sa.email, sa.uniqueId)),
      )

      return {
        secrets: secretsResult.secrets,
        secretFetchFailed: secretsResult.failed,
        secretFetchErrorMessage: secretsResult.errorMessage,
        serviceAccountKeys: keyResults.flat(),
        apiKeys,
        projectId,
      }
    }),
  )

  return {
    secrets: projectResults.flatMap((r) => r.secrets),
    serviceAccountKeys: projectResults.flatMap((r) => r.serviceAccountKeys),
    apiKeys: projectResults.flatMap((r) => r.apiKeys),
    secretFetchFailedProjectIds: projectResults.filter((r) => r.secretFetchFailed).map((r) => r.projectId),
    secretFetchFailures: projectResults
      .filter((r) => r.secretFetchFailed)
      .map((r) => ({ projectId: r.projectId, message: r.secretFetchErrorMessage ?? 'unknown error' })),
  }
}

function extractSetterEmail(labels: Record<string, string> | null | undefined): string | null {
  if (!labels) return null
  return labels['created_by'] ?? labels['owner'] ?? labels['creator'] ?? null
}

export async function scanGCPIntegration(
  integrationId: string,
  organizationId: string,
  collector: ScanLogCollector = createScanLogCollector(),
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
    collector.info(`Google Cloud 組織 ${config.organizationId} をスキャンします`)
    const projects = await fetchOrganizationProjects(resourceManager, folders, config.organizationId)
    projectIds = projects.map((p) => p.projectId)
    collector.info(`組織内のアクティブなプロジェクト ${projectIds.length} 件を検出しました`)
    if (projectIds.length === 0) {
      // 早期リターンせず処理を継続する。プロジェクトが全て削除された場合でも
      // 既存の identity_locations を soft-delete する必要があるため
      collector.info('組織内にアクティブなプロジェクトがないため、既存 Location の削除判定のみ行います')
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
    collector.warn('Location タイプ「gcp_secret_manager」を解決できないため、該当する Location をスキップします', { locationType: LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER })
  }

  collector.info(`Google Cloud インテグレーション「${integration.displayName}」をスキャンします（プロジェクト: ${projectIds.join(', ')}）`)
  const { secrets: discovered, serviceAccountKeys, apiKeys: allAPIKeys, secretFetchFailedProjectIds, secretFetchFailures } = await discoverGCPResources(secretManager, iam, apiKeys, projectIds)

  // 全プロジェクトでシークレット取得に失敗した場合は、個別プロジェクトの API 無効等では
  // なく認証・権限そのものの問題（キー失効・SA 無効化等）の可能性が高い。
  // 「成功・0 件」として soft-delete に進むとインベントリが全削除されるため、スキャンを失敗させる
  if (projectIds.length > 0 && secretFetchFailedProjectIds.length === projectIds.length) {
    throw new Error(
      `Secret Manager の取得が対象の全プロジェクト（${projectIds.join(', ')}）で失敗しました。認証情報・権限を確認してください`,
    )
  }
  for (const failure of secretFetchFailures) {
    collector.warn(
      `プロジェクト ${failure.projectId} の Secret Manager 取得に失敗しました（このプロジェクトの既存 Location は削除判定から除外）: ${failure.message}`,
      { projectId: failure.projectId },
    )
  }
  const firebaseKeyCount = allAPIKeys.filter(isFirebaseAutoCreatedAPIKey).length
  const discoveredAPIKeys = allAPIKeys.filter((key) => !isFirebaseAutoCreatedAPIKey(key))
  collector.info(`Secret ${discovered.length} 件・SA キー ${serviceAccountKeys.length} 件・API キー ${discoveredAPIKeys.length} 件を検出しました（Firebase 自動作成キー ${firebaseKeyCount} 件を除外）`)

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
      collector.warn('Google Cloud サービスが有効化されていないため、SA キーの Credential 作成をスキップします')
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
      collector.warn('Google Cloud サービスが有効化されていないため、API キーの Credential 作成をスキップします')
    }

    // soft-delete: 今回検出されなかった location を削除する。
    // ただしシークレット取得に失敗したプロジェクトの location は「見えなかっただけ」の
    // 可能性があるため対象から除外する（identifier は gcp_secret_manager:{projectId}:{name} 形式）
    const excludeFailedProjects = secretFetchFailedProjectIds.map((projectId) =>
      notLike(identityLocations.identifier, `gcp_secret_manager:${projectId}:%`),
    )

    if (seenIdentifiers.length > 0) {
      const deleted = await tx
        .update(identityLocations)
        .set({ deletedAt: new Date(), updatedAt: new Date() })
        .where(
          and(
            eq(identityLocations.integrationId, integrationId),
            isNull(identityLocations.deletedAt),
            notInArray(identityLocations.identifier, seenIdentifiers),
            ...excludeFailedProjects,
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
            ...excludeFailedProjects,
          ),
        )
        .returning()
      result.deleted = deleted.length
    }

    return result
  })
}
