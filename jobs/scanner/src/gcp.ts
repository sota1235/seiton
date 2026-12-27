import type { SecretManagerServiceClient } from '@google-cloud/secret-manager'
import type { iam_v1 } from '@googleapis/iam'
import type { apikeys_v2 } from '@googleapis/apikeys'
import { createId } from '@paralleldrive/cuid2'
import { LOCATION_ARCHIVED_REASONS, ownerLabelKeysFromConfig, parseIssuerExpiry, toCredentialName, type OwnerLabel } from '@seiton/shared'
import { and, eq, like, notLike } from 'drizzle-orm'
import { db, identityLocations, identityCredentials, resolveServiceKeyType, autoActivateForIntegration, resolveLocationType, LOCATION_TYPE_KEYS, isTenantServiceAccountOwnedBy } from '@seiton/db'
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
import { applyOwnerLabels, loadOwnerDirectory } from './location-owners'
import {
  clearLocationArchivedReason,
  escapeLikePattern,
  scannedDetailsChanged,
  softDeleteMissingLocations,
  syncCredentialPresence,
  issuerExpiryChanged,
  loadIntegrationOfType,
  SYSTEM_ACTOR,
  type ScanResult as BaseScanResult,
  upsertScannedLocation,
  extractSetterEmail,
  toOwnerLabels,
} from './scan-helpers'
import { createGCPClients, type GCPAuthConfig } from './gcp-clients'
import { confirmDisabledProjects, getSecretManagerDisabledConsumer } from './gcp-api-disabled'

export { createGCPClients } from './gcp-clients'
import { logScannerError } from './scanner-error'
import type { ScanLogCollector } from './scan-log-collector'
import type { GCPCredentialPayload } from '@seiton/credentials-db'

/**
 * credentials DB のペイロードを認証設定に変換する。
 * authMethod が欠落している既存レコードは従来のキー方式として扱う（後方互換）
 */
export function toGCPAuthConfig(cred: GCPCredentialPayload): GCPAuthConfig {
  if (cred.authMethod === 'impersonation') {
    return { authMethod: 'impersonation', serviceAccountEmail: cred.serviceAccountEmail }
  }
  return { authMethod: 'service_account_key', serviceAccountKeyJson: cred.serviceAccountKeyJson }
}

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
  /**
   * Secret Manager の取得に失敗したプロジェクトと原因。
   * 該当プロジェクトは soft-delete の対象から除外し、原因は scan_log_entries の警告に含める
   */
  secretFetchFailures: {
    projectId: string
    message: string
    /** Secret Manager API が無効なことによる失敗なら、エラーが指すプロジェクト（projects/...） */
    disabledConsumer: string | null
  }[]
  /** SA 一覧 / SA キー取得のいずれかが失敗したプロジェクト。SA キーの消失判定から外す */
  serviceAccountKeyFailedProjectIds: string[]
  /** API キー取得が失敗したプロジェクト。API キーの消失判定から外す */
  apiKeyFailedProjectIds: string[]
  /**
   * どのプロジェクトでも、シークレット・SA・API キーの一覧を 1 つも取得できなかった。
   * 認証情報が無効なら必ず true になり、API が無効なだけなら他の種別が取れるので false になる
   */
  allFetchesFailed: boolean
}

type ScanResult = BaseScanResult & { credentialsCreated: number }

export async function discoverGCPResources(
  secretManager: SecretManagerServiceClient,
  iam: iam_v1.Iam,
  apiKeysClient: apikeys_v2.Apikeys,
  projectIds: string[],
  collector?: ScanLogCollector,
): Promise<DiscoveryResult> {
  const projectResults = await Promise.all(
    projectIds.map(async (projectId) => {
      // シークレットの取得失敗は「そのプロジェクトの状態が見えない」であって
      // 「シークレットが 0 件」ではない。soft-delete の誤削除を防ぐため区別して返す
      const fetchSecrets = async (): Promise<{
        secrets: DiscoveredGCPSecret[]
        failure: DiscoveryResult['secretFetchFailures'][number] | null
      }> => {
        try {
          return { secrets: await fetchSecretManagerSecrets(secretManager, projectId), failure: null }
        } catch (err) {
          logScannerError(`fetching Secret Manager secrets for project ${projectId}`, err)
          return {
            secrets: [],
            failure: {
              projectId,
              message: err instanceof Error ? err.message : String(err),
              disabledConsumer: getSecretManagerDisabledConsumer(err),
            },
          }
        }
      }

      // Credential の消失判定は「一覧を完全に取得できた」ときだけ行うため、
      // 握りつぶされる取得失敗をここで記録する
      let serviceAccountListFailed = false
      let serviceAccountKeyFetchFailed = false
      let apiKeyFetchFailed = false
      const [secretsResult, serviceAccountList, apiKeys] = await Promise.all([
        fetchSecrets(),
        fetchServiceAccounts(iam, projectId, collector, () => { serviceAccountListFailed = true }),
        fetchAPIKeys(apiKeysClient, projectId, collector, () => { apiKeyFetchFailed = true }),
      ])

      const keyResults = await Promise.all(
        serviceAccountList.map((sa) =>
          fetchServiceAccountKeys(iam, projectId, sa.email, sa.uniqueId, collector, () => { serviceAccountKeyFetchFailed = true }),
        ),
      )

      return {
        secrets: secretsResult.secrets,
        secretFetchFailure: secretsResult.failure,
        serviceAccountKeys: keyResults.flat(),
        apiKeys,
        projectId,
        serviceAccountKeyFetchFailed: serviceAccountListFailed || serviceAccountKeyFetchFailed,
        apiKeyFetchFailed,
        allFetchesFailed: secretsResult.failure !== null && serviceAccountListFailed && apiKeyFetchFailed,
      }
    }),
  )

  return {
    secrets: projectResults.flatMap((r) => r.secrets),
    serviceAccountKeys: projectResults.flatMap((r) => r.serviceAccountKeys),
    apiKeys: projectResults.flatMap((r) => r.apiKeys),
    secretFetchFailures: projectResults.map((r) => r.secretFetchFailure).filter((failure) => failure !== null),
    serviceAccountKeyFailedProjectIds: projectResults.filter((r) => r.serviceAccountKeyFetchFailed).map((r) => r.projectId),
    apiKeyFailedProjectIds: projectResults.filter((r) => r.apiKeyFetchFailed).map((r) => r.projectId),
    allFetchesFailed: projectResults.length > 0 && projectResults.every((r) => r.allFetchesFailed),
  }
}


export async function scanGCPIntegration(
  integrationId: string,
  organizationId: string,
  collector: ScanLogCollector,
): Promise<ScanResult> {
  const integration = await loadIntegrationOfType(db, { integrationId, organizationId, type: 'gcp', label: 'a Google Cloud' })

  const dbCred = await readGCPCredential(integrationId, organizationId)
  if (!dbCred) {
    throw new Error('Google Cloud integration credential is not configured')
  }

  // キーレス方式では、impersonate するテナント SA がこの組織に払い出したものであることを
  // 必ず確認する（confused deputy 対策の要。docs/specs/spec-gcp-keyless.md §5）。
  // 接続 API はサーバ側で SA を解決するため通常は一致するが、credentials DB へ
  // 直接投入する運用経路（管理スクリプト等）が残るため、実行時にも検証する
  if (dbCred.authMethod === 'impersonation') {
    const owned = await isTenantServiceAccountOwnedBy(organizationId, dbCred.serviceAccountEmail)
    if (!owned) {
      // 他組織の SA を指している場合と、切断で無効化済みの SA の両方をここで止める
      throw new Error(
        'この組織で有効なテナントサービスアカウントではないため、スキャンを中止しました。接続の認証情報を保存し直してください',
      )
    }
  }

  const { secretManager, iam, apiKeys, resourceManager, folders } = await createGCPClients(
    toGCPAuthConfig(dbCred),
  )

  let projectIds: string[]
  if (dbCred.organizationId) {
    collector.info(`Google Cloud 組織 ${dbCred.organizationId} をスキャンします`)
    const projects = await fetchOrganizationProjects(resourceManager, folders, dbCred.organizationId)
    projectIds = projects.map((p) => p.projectId)
    collector.info(`組織内のアクティブなプロジェクト ${projectIds.length} 件を検出しました`)
    if (projectIds.length === 0) {
      // 早期リターンせず処理を継続する。プロジェクトが全て削除された場合でも
      // 既存の identity_locations を soft-delete する必要があるため
      collector.info('組織内にアクティブなプロジェクトがないため、既存 Location の削除判定のみ行います')
    }
  } else if (dbCred.projectId) {
    projectIds = [dbCred.projectId]
  } else {
    // organizationId / projectId は credential レコード由来（環境変数ではない）
    throw new Error(
      'Google Cloud integration credential には organizationId か projectId のどちらかが必要です',
    )
  }

  // Google Cloud プリセットサービスを自動有効化（未有効化 or 無効化済みの場合）
  await autoActivateForIntegration(organizationId, 'gcp', SYSTEM_ACTOR)

  // Secret Manager location のタイプを組織の serviceId / typeId に解決する
  const secretManagerType = await resolveLocationType(organizationId, LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER)
  if (!secretManagerType) {
    collector.warn('Location タイプ「gcp_secret_manager」を解決できないため、該当する Location をスキップします', { locationType: LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER })
  }

  collector.info(`Google Cloud インテグレーション「${integration.displayName}」をスキャンします（プロジェクト: ${projectIds.join(', ')}）`)
  const { secrets: discovered, serviceAccountKeys, apiKeys: allAPIKeys, secretFetchFailures, serviceAccountKeyFailedProjectIds, apiKeyFailedProjectIds, allFetchesFailed } = await discoverGCPResources(secretManager, iam, apiKeys, projectIds, collector)
  // API が無効だと確認できたプロジェクトは「見えなかった」のではなく「使えなくなった」とわかるため、
  // 既存の Location をアーカイブする。確認できない失敗は削除判定から外す
  const disabledProjectIds = await confirmDisabledProjects(resourceManager, secretFetchFailures)
  const secretFetchFailedProjectIds = secretFetchFailures
    .map((failure) => failure.projectId)
    .filter((projectId) => !disabledProjectIds.has(projectId))

  // 失敗理由はスキャン全体を失敗させる場合にも詳細を残したいため、
  // throw より先に entries へ記録する
  for (const failure of secretFetchFailures) {
    if (disabledProjectIds.has(failure.projectId)) {
      // Secret Manager を使っていないだけのプロジェクトで毎回「一部失敗」にならないよう、警告にはしない
      collector.info(
        `プロジェクト ${failure.projectId} では Secret Manager API が無効です（既存の Location があればアーカイブします）`,
        { projectId: failure.projectId },
      )
      continue
    }
    collector.warn(
      `プロジェクト ${failure.projectId} の Secret Manager 取得に失敗しました（このプロジェクトの既存 Location は削除判定から除外）: ${failure.message}`,
      { projectId: failure.projectId },
    )
  }

  // 何も取得できなかった場合は、認証・権限そのものの問題（キー失効・SA 無効化等）とみなして
  // スキャンを失敗させる。Secret Manager だけの失敗は、API を使っていないプロジェクトでも起きるため
  // 続行する（失敗したプロジェクトの Location は、下の soft-delete の対象から外れる）。
  // 「API が無効」は認証が通ったうえで返る応答なので、確認できていれば認証の問題ではない
  if (allFetchesFailed && disabledProjectIds.size === 0) {
    throw new Error(
      `対象の全プロジェクト（${projectIds.join(', ')}）で、シークレット・サービスアカウント・API キーのいずれも取得できませんでした。認証情報・権限を確認してください`,
    )
  }
  const firebaseKeyCount = allAPIKeys.filter(isFirebaseAutoCreatedAPIKey).length
  const discoveredAPIKeys = allAPIKeys.filter((key) => !isFirebaseAutoCreatedAPIKey(key))
  collector.info(`Secret ${discovered.length} 件・SA キー ${serviceAccountKeys.length} 件・API キー ${discoveredAPIKeys.length} 件を検出しました（Firebase 自動作成キー ${firebaseKeyCount} 件を除外）`)

  const ownerLabelKeys = ownerLabelKeysFromConfig(integration.config)

  return db.transaction(async (tx) => {
    const ownerDirectory = await loadOwnerDirectory(tx, organizationId, ownerLabelKeys)
    const result: ScanResult = { found: discovered.length + serviceAccountKeys.length + discoveredAPIKeys.length, created: 0, updated: 0, deleted: 0, credentialsCreated: 0 }
    const seenIdentifiers: string[] = []
    const labelsByIdentifier = new Map<string, OwnerLabel[]>()
    // 内訳（summary）用に SA キー / API キーの Credential 作成数を分けて数える
    let saKeyCredentialsCreated = 0
    let apiKeyCredentialsCreated = 0

    // Secret Manager シークレット処理
    for (const secret of discovered) {
      const identifier = `gcp_secret_manager:${secret.projectId}:${secret.name}`
      // 解決できなかった場合も seen に含め、既存 location が誤って soft-delete されないようにする
      seenIdentifiers.push(identifier)

      if (!secretManagerType) continue

      const setterEmail = extractSetterEmail(secret.labels)
      // アノテーションにはチーム名やメールアドレスをそのまま書けるため、ラベルより先に見る
      labelsByIdentifier.set(identifier, [
        ...toOwnerLabels(secret.annotations).map((label) => ({ ...label, confidential: true })),
        ...toOwnerLabels(secret.labels),
      ])

      const path = `${secret.projectId}/${secret.name}`
      // タイプと path から導出できる値のため、既存レコードもスキャンのたびに上書きする
      // （リンク未設定のレコードのバックフィルと、URL 形式変更時の追随を兼ねる）
      const configUrl = buildLocationConfigUrl(LOCATION_TYPE_KEYS.GCP_SECRET_MANAGER, path)

      const outcome = await upsertScannedLocation(tx, {
        organizationId,
        integrationId,
        type: secretManagerType,
        identifier,
        path,
        configUrl,
        rawMetadata: secret.rawMetadata,
        setterEmail,
      })
      result[outcome]++
    }
    await applyOwnerLabels(tx, collector, {
      organizationId,
      integrationId,
      keys: ownerLabelKeys,
      directory: ownerDirectory,
      labelsByIdentifier,
    })

    // SA キー処理: Credential のみ作成（location は作成しない。SA key の実態がどこにあるかはスキャナーでは特定できないため）
    // NOTE: SA キーの Credential は soft-delete の対象外。Google Cloud IAM API でキーが削除されたことを検知しても
    // Credential の削除判断はユーザーが行うべきため、スキャナーでは作成のみ行う
    const gcpSaKeyResolved = await resolveServiceKeyType(organizationId, 'Google Cloud', 'Service Account Key')

    // 発行元に存在すると確認できた Credential の id（存在の同期に使う）
    const seenSaKeyProjects = new Map<string, string>()
    const saKeyStatusById = new Map<string, string | null>()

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

        const issuerExpiresAt = parseIssuerExpiry(saKey.rawMetadata['validBeforeTime'])
        const credentialId = existingCredential?.id ?? createId()
        seenSaKeyProjects.set(credentialId, saKey.projectId)
        saKeyStatusById.set(credentialId, saKey.rawMetadata['disabled'] === true ? 'inactive' : 'active')

        if (existingCredential) {
          if (issuerExpiryChanged(existingCredential.issuerExpiresAt, issuerExpiresAt)) {
            await tx
              .update(identityCredentials)
              .set({ issuerExpiresAt, updatedAt: new Date() })
              .where(eq(identityCredentials.id, existingCredential.id))
          }
        } else {
          const configUrl = saKey.serviceAccountUniqueId
            ? `https://console.cloud.google.com/iam-admin/serviceaccounts/details/${encodeURIComponent(saKey.serviceAccountUniqueId)}?project=${encodeURIComponent(saKey.projectId)}`
            : `https://console.cloud.google.com/iam-admin/serviceaccounts?project=${encodeURIComponent(saKey.projectId)}`
          await tx.insert(identityCredentials).values({
            id: credentialId,
            organizationId,
            serviceId: gcpSaKeyResolved.serviceId,
            keyTypeId: gcpSaKeyResolved.keyTypeId,
            // 名前は作成時のみ自動生成する（以後はユーザーの編集を尊重し、スキャナは上書きしない）
            name: toCredentialName(saKey.serviceAccountEmail),
            purpose: `Google Cloud Service Account Key for ${saKey.serviceAccountEmail}`,
            permissions: { source: 'scanner', summary: 'service-account' },
            sensitivityLevel: 'high',
            identifierHint,
            issuerExpiresAt,
            configUrl,
            enrichmentSource: 'scanner',
            enrichedBy: null,
          })
          result.credentialsCreated++
          saKeyCredentialsCreated++
        }
      }

      // SA キーの存在と状態の同期（spec-inventory-lifecycle.md §6.1）。
      // SA 一覧 / キー取得が失敗したプロジェクトのキーは「消えた」と判定しない
      await syncCredentialPresence(tx, {
        organizationId,
        integrationId,
        keyTypeId: gcpSaKeyResolved.keyTypeId,
        seenCredentialIds: [...seenSaKeyProjects.keys()],
        issuerStatusById: saKeyStatusById,
        complete: true,
        scopes: { byCredentialId: seenSaKeyProjects, failed: serviceAccountKeyFailedProjectIds },
      })
    } else {
      collector.warn('Google Cloud サービスが有効化されていないため、SA キーの Credential 作成をスキップします')
    }

    // API Key 処理: Credential のみ作成（SA Key と同じパターン）
    const gcpApiKeyResolved = await resolveServiceKeyType(organizationId, 'Google Cloud', 'API Key')
    const seenApiKeyProjects = new Map<string, string>()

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
        if (existingCredential) seenApiKeyProjects.set(existingCredential.id, apiKey.projectId)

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
          const credentialId = createId()
          seenApiKeyProjects.set(credentialId, apiKey.projectId)
          await tx.insert(identityCredentials).values({
            id: credentialId,
            organizationId,
            serviceId: gcpApiKeyResolved.serviceId,
            keyTypeId: gcpApiKeyResolved.keyTypeId,
            // 名前は作成時のみ自動生成する（以後はユーザーの編集を尊重し、スキャナは上書きしない）
            name: toCredentialName(displayLabel),
            purpose: `Google Cloud API Key: ${displayLabel}`,
            permissions: newPermissions,
            sensitivityLevel: 'high',
            identifierHint,
            configUrl,
            enrichmentSource: 'scanner',
            enrichedBy: null,
          })
          result.credentialsCreated++
          apiKeyCredentialsCreated++
        } else {
          // permissions に変更があれば上書き。configUrl が未設定ならバックフィル
          const permissionsChanged = scannedDetailsChanged(existingCredential.permissions, newPermissions.details)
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

      // API キーの存在の同期。取得に失敗したプロジェクトのキーは「消えた」と判定しない
      await syncCredentialPresence(tx, {
        organizationId,
        integrationId,
        keyTypeId: gcpApiKeyResolved.keyTypeId,
        seenCredentialIds: [...seenApiKeyProjects.keys()],
        complete: true,
        scopes: { byCredentialId: seenApiKeyProjects, failed: apiKeyFailedProjectIds },
      })
    } else {
      collector.warn('Google Cloud サービスが有効化されていないため、API キーの Credential 作成をスキップします')
    }

    // soft-delete: 今回検出されなかった location を削除する。
    // ただしシークレット取得に失敗したプロジェクトの location は「見えなかっただけ」の
    // 可能性があるため対象から除外する（identifier は gcp_secret_manager:{projectId}:{name} 形式）
    const projectPattern = (projectId: string) => `gcp_secret_manager:${escapeLikePattern(projectId)}:%`
    const excludeUnfetchedProjects = secretFetchFailures.map(({ projectId }) =>
      notLike(identityLocations.identifier, projectPattern(projectId)),
    )

    result.deleted = await softDeleteMissingLocations(tx, {
      integrationId,
      seenIdentifiers,
      excludeConditions: excludeUnfetchedProjects,
    })

    // API が無効化されたプロジェクトは、中のシークレットが残っている可能性がある。
    // 削除された場合と案内を分けるため、理由を付けてアーカイブする
    for (const projectId of disabledProjectIds) {
      result.deleted += await softDeleteMissingLocations(tx, {
        integrationId,
        seenIdentifiers: [],
        onlyCondition: like(identityLocations.identifier, projectPattern(projectId)),
        archivedReason: LOCATION_ARCHIVED_REASONS.API_DISABLED,
      })
    }

    await clearLocationArchivedReason(tx, {
      integrationId,
      reason: LOCATION_ARCHIVED_REASONS.API_DISABLED,
      excludeConditions: excludeUnfetchedProjects,
    })

    result.summary = [
      {
        resource: 'gcp_secrets',
        found: discovered.length,
        created: result.created,
        updated: result.updated,
        deleted: result.deleted,
      },
      {
        resource: 'gcp_service_account_keys',
        found: serviceAccountKeys.length,
        credentialsCreated: saKeyCredentialsCreated,
      },
      {
        resource: 'gcp_api_keys',
        found: discoveredAPIKeys.length,
        credentialsCreated: apiKeyCredentialsCreated,
      },
    ]

    return result
  })
}
