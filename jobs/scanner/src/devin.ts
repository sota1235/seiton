import { createId } from '@paralleldrive/cuid2'
import { and, eq, notLike } from 'drizzle-orm'
import {
  db,
  identityCredentials,
  identityLocations,
  resolveServiceKeyType,
  autoActivateForIntegration,
  resolveLocationType,
  LOCATION_TYPE_KEYS,
} from '@seiton/db'
import { readDevinCredential } from '@seiton/credentials-db/reader'
import { devinApiSettingsUrl, toCredentialName } from '@seiton/shared'
import { mapWithConcurrency } from './concurrency'
import {
  type DevinOrganization,
  type DevinServiceUser,
  type DiscoveredDevinApiKey,
  type DiscoveredDevinSecret,
  fetchOrganizationSecrets,
  fetchOrganizations,
  fetchSelfServiceUserId,
  fetchServiceUserApiKeys,
  fetchServiceUsers,
} from './devin-fetch'
import { buildLocationConfigUrl } from './location-config-url'
import { buildLocationName } from './location-name'
import { classifyScannerError, logScannerError } from './scanner-error'
import {
  escapeLikePattern,
  issuerExpiryChanged,
  loadIntegrationOfType,
  scannedDetailsChanged,
  shouldUpdateLastUsedAt,
  softDeleteMissingLocations,
  syncCredentialPresence,
  SYSTEM_ACTOR,
  type ScanResult as BaseScanResult,
  upsertScannedLocation,
} from './scan-helpers'
import type { ScanLogCollector } from './scan-log-collector'

type ScanResult = BaseScanResult & { credentialsCreated: number; credentialsUpdated: number }

/** サービスプリセット `Devin` の名前と、スキャナが列挙するキータイプ名（seed と一致させる） */
const DEVIN_SERVICE_NAME = 'Devin'
const DEVIN_API_KEY_TYPE_NAME = 'Service User API Key'

const FETCH_CONCURRENCY = 5

/** identity_locations.identifier は varchar(500)。名前以外の部分を残せる長さに切り詰める */
const SECRET_NAME_IN_IDENTIFIER_MAX = 250

/** identity_credentials.identifier_hint のカラム長 */
const IDENTIFIER_HINT_MAX = 50

type SecretDiscovery = {
  organizations: DevinOrganization[]
  secrets: DiscoveredDevinSecret[]
  /** Secrets の取得に失敗した組織。アーカイブの判定から除外する */
  failedOrganizationIds: string[]
}

type DiscoveredKey = { key: DiscoveredDevinApiKey; serviceUser: DevinServiceUser }

type ApiKeyDiscovery = {
  keys: DiscoveredKey[]
  /** キーの一覧を取得できなかった service user。消失の判定から除外する */
  failedServiceUserIds: string[]
}

function errorMessage(err: unknown): string {
  return classifyScannerError(err).message
}

async function discoverSecrets(
  apiKey: string,
  organizationId: string | null,
  collector: ScanLogCollector,
): Promise<SecretDiscovery> {
  // 組織を指定した接続では対象が 1 つなので、失敗したらスキャン全体を失敗させる
  if (organizationId !== null) {
    return {
      organizations: [{ organizationId, name: null }],
      secrets: await fetchOrganizationSecrets(apiKey, organizationId),
      failedOrganizationIds: [],
    }
  }

  // 組織の一覧が取れないと「組織が 0 件」と区別できず、全 Location がアーカイブされるため throw させる
  const organizations = await fetchOrganizations(apiKey)
  const failedOrganizationIds: string[] = []
  const secrets = await mapWithConcurrency(organizations, FETCH_CONCURRENCY, async (organization) => {
    try {
      return await fetchOrganizationSecrets(apiKey, organization.organizationId)
    } catch (err) {
      logScannerError(
        `fetching Devin secrets for organization ${organization.name ?? organization.organizationId}`,
        err,
        collector,
      )
      failedOrganizationIds.push(organization.organizationId)
      return []
    }
  })
  return { organizations, secrets: secrets.flat(), failedOrganizationIds }
}

/** スキャンに使っているキー自身の service user。特定できなければ undefined、service user のキーでなければ null */
async function resolveSelfServiceUserId(apiKey: string, collector: ScanLogCollector): Promise<string | null | undefined> {
  try {
    return await fetchSelfServiceUserId(apiKey)
  } catch (err) {
    collector.info(`スキャンに使っているキー自身の service user を特定できませんでした: ${errorMessage(err)}`)
    return undefined
  }
}

/** service user の API キーを集める。一覧を取得できる見込みがなければ null（消失の判定もしない） */
async function discoverApiKeys(apiKey: string, collector: ScanLogCollector): Promise<ApiKeyDiscovery | null> {
  let serviceUsers: DevinServiceUser[]
  try {
    serviceUsers = await fetchServiceUsers(apiKey)
  } catch (err) {
    collector.warn(
      `service user の一覧を取得できないため、API キーの取り込みをスキップします。View Account Membership の権限を確認してください: ${errorMessage(err)}`,
    )
    return null
  }

  const failures: { serviceUserId: string; message: string }[] = []
  const keys = await mapWithConcurrency(serviceUsers, FETCH_CONCURRENCY, async (serviceUser) => {
    try {
      const found = await fetchServiceUserApiKeys(apiKey, serviceUser)
      return found.map((key) => ({ key, serviceUser }))
    } catch (err) {
      // 削除済みの service user は一覧に残っていてもキーを引けないことがある。キーも無くなっている
      if (serviceUser.deletedAt && classifyScannerError(err).status === 404) return []
      failures.push({ serviceUserId: serviceUser.serviceUserId, message: errorMessage(err) })
      return []
    }
  })

  // 権限がないと全員分が同じ理由で失敗するため、1 件ずつではなくまとめて記録する
  if (failures.length > 0) {
    collector.warn(
      `service user ${serviceUsers.length} 件のうち ${failures.length} 件で API キーの一覧を取得できませんでした。Manage Account Service Users の権限を確認してください: ${failures[0]!.message}`,
      { serviceUserIds: failures.map((f) => f.serviceUserId) },
    )
  }

  return {
    keys: keys.flat(),
    failedServiceUserIds: failures.map((f) => f.serviceUserId),
  }
}

function buildPermissions({ key, serviceUser }: DiscoveredKey) {
  return {
    source: 'scanner',
    summary: 'devin-service-user-api-key',
    // 最終使用日時は専用の列に持つ。ここに入れると、使われるたびに差分として扱われてしまう
    details: {
      status: key.status,
      serviceUserId: serviceUser.serviceUserId,
      serviceUserName: serviceUser.name,
      roles: serviceUser.roles,
      createdAt: key.createdAt?.toISOString() ?? null,
      expiresAt: key.expiresAt?.toISOString() ?? null,
    },
  }
}

/** Credential の名前。キー名だけでは持ち主が分からないため、service user の名前を先に置く */
function buildCredentialName({ key, serviceUser }: DiscoveredKey): string {
  const owner = serviceUser.name ?? serviceUser.serviceUserId
  return key.name && key.name !== owner ? `${owner}: ${key.name}` : owner
}

/**
 * Devin インテグレーションのスキャン。
 *
 * - Secrets（Devin に預けた認証情報）を Location として登録する
 * - Enterprise 全体をスキャンする接続では、service user の API キーを Credential として登録し、
 *   発行元の状態を同期する。組織単位のキーでは API キーを一覧できないため、Secrets だけを取り込む
 *
 * docs/adr/022-devin-scan-scope.md
 */
export async function scanDevinIntegration(
  integrationId: string,
  organizationId: string,
  collector: ScanLogCollector,
): Promise<ScanResult> {
  const integration = await loadIntegrationOfType(db, { integrationId, organizationId, type: 'devin', label: 'a Devin' })

  const dbCred = await readDevinCredential(integrationId, organizationId)
  if (!dbCred) {
    throw new Error('Devin integration credential is not configured')
  }
  const { apiKey, organizationId: devinOrganizationId } = dbCred

  // Devin プリセットサービスを自動有効化（未有効化 or 無効化済みの場合）
  await autoActivateForIntegration(organizationId, 'devin', SYSTEM_ACTOR)

  const secretType = await resolveLocationType(organizationId, LOCATION_TYPE_KEYS.DEVIN_SECRET)
  if (!secretType) {
    collector.warn('Location タイプ「devin_secret」を解決できないため、該当する Location をスキップします', {
      locationType: LOCATION_TYPE_KEYS.DEVIN_SECRET,
    })
  }

  collector.info(
    `Devin インテグレーション「${integration.displayName}」をスキャンします（${devinOrganizationId ?? 'Enterprise 全体'}）`,
  )

  const { organizations, secrets, failedOrganizationIds } = await discoverSecrets(apiKey, devinOrganizationId, collector)
  const apiKeys = devinOrganizationId === null ? await discoverApiKeys(apiKey, collector) : null
  const selfServiceUserId = await resolveSelfServiceUserId(apiKey, collector)
  if (apiKeys && selfServiceUserId === undefined) {
    collector.warn('二重登録を避けるため、新しい API キーの登録を次回に見送ります')
  }

  // Secrets も API キーも 1 つも見えないのは、個別の失敗ではなくキーや権限の問題。
  // 「一部失敗」にすると、何も取り込めていないことに気づきにくい
  const noSecretsVisible = failedOrganizationIds.length === organizations.length
  const noKeysVisible = apiKeys === null || (apiKeys.keys.length === 0 && apiKeys.failedServiceUserIds.length > 0)
  if (noSecretsVisible && noKeysVisible) {
    throw new Error('Devin の Secrets と API キーをどちらも取得できませんでした。API キーの有効期限とロールの権限を確認してください')
  }

  // Enterprise には必ず組織があるため、0 件は権限の問題とみなし、消えたとは判定しない
  const noOrganizations = organizations.length === 0
  if (noOrganizations) {
    collector.warn('組織が 1 つも見つからないため、Secrets の同期をスキップします。View Organizations の権限を確認してください')
  }

  collector.info(
    `Secrets ${secrets.length} 件（組織 ${organizations.length} 件）${apiKeys ? `・Service User API Key ${apiKeys.keys.length} 件` : ''}を検出しました`,
  )

  const keyType = apiKeys
    ? await resolveServiceKeyType(organizationId, DEVIN_SERVICE_NAME, DEVIN_API_KEY_TYPE_NAME)
    : null
  if (apiKeys && !keyType) {
    collector.warn(
      'Devin サービスまたはキータイプ「Service User API Key」を解決できないため、API キーの Credential 作成をスキップします',
    )
  }

  return db.transaction(async (tx) => {
    const now = new Date()
    const result: ScanResult = {
      found: secrets.length + (apiKeys?.keys.length ?? 0),
      created: 0,
      updated: 0,
      deleted: 0,
      credentialsCreated: 0,
      credentialsUpdated: 0,
    }

    // 預かっているキーの service user を管理 Credential に残す。キーを差し替えた後や、
    // 別の接続のスキャンでも、同じキーを二重に登録しないための手がかりになる
    if (selfServiceUserId) {
      await tx
        .update(identityCredentials)
        .set({ issuerScope: selfServiceUserId })
        .where(and(
          eq(identityCredentials.organizationId, organizationId),
          eq(identityCredentials.managedIntegrationId, integrationId),
        ))
    }

    // スキャン範囲を 1 つの組織に変えると、取り込み済みの API キーは同期できなくなる。
    // 同期元を外さないと「発行元に存在する」とみなされ続け、アーカイブできない
    if (devinOrganizationId !== null) {
      await tx
        .update(identityCredentials)
        .set({ sourceIntegrationId: null, updatedAt: now })
        .where(and(
          eq(identityCredentials.organizationId, organizationId),
          eq(identityCredentials.sourceIntegrationId, integrationId),
        ))
    }

    // Devin で名前を変えても同じ Location として扱えるよう、シークレットの ID で引く
    const existingLocations = secretType
      ? await tx.query.identityLocations.findMany({
          columns: { id: true, identifier: true, rawMetadata: true },
          where: and(
            eq(identityLocations.organizationId, organizationId),
            eq(identityLocations.integrationId, integrationId),
            eq(identityLocations.typeId, secretType.typeId),
          ),
        })
      : []
    const locationBySecret = new Map(
      existingLocations.map((row) => {
        const meta = row.rawMetadata as { organizationId?: string; secretId?: string } | null
        return [`${meta?.organizationId}/${meta?.secretId}`, row] as const
      }),
    )

    const seenIdentifiers: string[] = []
    for (const secret of secrets) {
      const name = secret.name ?? secret.secretId
      // 同じ組織に同名のシークレットを作れるので、ID も付けて一意にする
      const identifier = `devin_secret:${secret.organizationId}:${name.slice(0, SECRET_NAME_IN_IDENTIFIER_MAX)}:${secret.secretId}`
      // タイプを解決できなかった場合も含め、既存の Location を誤ってアーカイブしない
      seenIdentifiers.push(identifier)
      if (!secretType) continue

      const path = `${secret.organizationId}/${name}`
      const organizationName = organizations.find((o) => o.organizationId === secret.organizationId)?.name ?? null
      // 組織を 1 つ指定した接続では組織名が分からず、ID を出しても見分ける役に立たないので省く
      const organizationLabel = organizationName ?? (devinOrganizationId === null ? secret.organizationId : null)
      const known = locationBySecret.get(`${secret.organizationId}/${secret.secretId}`)
      if (known && known.identifier !== identifier) {
        await tx.update(identityLocations).set({ identifier, path }).where(eq(identityLocations.id, known.id))
      }
      const outcome = await upsertScannedLocation(tx, {
        organizationId,
        integrationId,
        type: secretType,
        identifier,
        name: buildLocationName(LOCATION_TYPE_KEYS.DEVIN_SECRET, [organizationLabel], name),
        path,
        configUrl: buildLocationConfigUrl(LOCATION_TYPE_KEYS.DEVIN_SECRET, path),
        rawMetadata: {
          ...secret.rawMetadata,
          organizationId: secret.organizationId,
          organizationName,
        },
      })
      result[outcome]++
    }

    if (apiKeys && keyType) {
      const existingRows = await tx.query.identityCredentials.findMany({
        where: and(
          eq(identityCredentials.organizationId, organizationId),
          eq(identityCredentials.keyTypeId, keyType.keyTypeId),
        ),
      })
      const byIssuerId = new Map(
        existingRows.flatMap((row) => (row.issuerCredentialId ? [[row.issuerCredentialId, row] as const] : [])),
      )

      // 管理 Credential（差し替えで解放した行を含む）はキー ID を持たず、service user だけを記録している
      const ownServiceUserIds = new Set(
        existingRows.flatMap((row) => (!row.issuerCredentialId && row.issuerScope ? [row.issuerScope] : [])),
      )
      if (selfServiceUserId) ownServiceUserIds.add(selfServiceUserId)

      const issuerStatusById = new Map<string, string | null>()
      const serviceUserIdByCredentialId = new Map<string, string>()

      for (const discovered of apiKeys.keys) {
        const { key, serviceUser } = discovered
        const existing = byIssuerId.get(key.apiKeyId)
        const permissions = buildPermissions(discovered)
        let credentialId: string

        if (!existing) {
          // 最初に見つけた時点で使えないキーは登録しない。Devin のキーは既定で 30 日で切れ、
          // 切れたキーも一覧に残り続けるため、登録すると要対応が過去のキーで埋まる
          if (key.status !== 'active') continue
          // seiton が預かっている（いた）キーは管理 Credential として登録済み。API からはどのキーか
          // 分からないため、同じ service user のキーはすべて登録しない
          if (selfServiceUserId === undefined || ownServiceUserIds.has(serviceUser.serviceUserId)) continue

          credentialId = createId()
          const name = buildCredentialName(discovered)
          await tx.insert(identityCredentials).values({
            id: credentialId,
            organizationId,
            serviceId: keyType.serviceId,
            keyTypeId: keyType.keyTypeId,
            // 名前は作成時のみ自動生成する（以後はユーザーの編集を尊重し、スキャナは上書きしない）
            name: toCredentialName(name),
            purpose: `Devin Service User API Key: ${name}`.slice(0, 500),
            permissions,
            sensitivityLevel: 'high',
            identifierHint: key.apiKeyId.slice(0, IDENTIFIER_HINT_MAX),
            issuerCredentialId: key.apiKeyId,
            issuerExpiresAt: key.expiresAt,
            lastUsedAt: key.lastUsedAt,
            configUrl: devinApiSettingsUrl(),
            enrichmentSource: 'scanner',
            enrichedBy: null,
            createdAt: now,
            updatedAt: now,
          })
          result.credentialsCreated++
        } else {
          credentialId = existing.id
          const scannerOwnsPermissions =
            existing.permissions === null || (existing.permissions as { source?: unknown }).source === 'scanner'
          const permissionsChanged =
            scannerOwnsPermissions && scannedDetailsChanged(existing.permissions, permissions.details)
          const expiryChanged = issuerExpiryChanged(existing.issuerExpiresAt, key.expiresAt)
          const lastUsedAdvanced = shouldUpdateLastUsedAt(existing.lastUsedAt, key.lastUsedAt)

          if (permissionsChanged || expiryChanged || lastUsedAdvanced) {
            await tx
              .update(identityCredentials)
              .set({
                ...(permissionsChanged ? { permissions } : {}),
                ...(expiryChanged ? { issuerExpiresAt: key.expiresAt } : {}),
                ...(lastUsedAdvanced ? { lastUsedAt: key.lastUsedAt } : {}),
                updatedAt: now,
              })
              .where(eq(identityCredentials.id, credentialId))
            result.credentialsUpdated++
          }
        }

        issuerStatusById.set(credentialId, key.status)
        serviceUserIdByCredentialId.set(credentialId, serviceUser.serviceUserId)
      }

      await syncCredentialPresence(tx, {
        organizationId,
        integrationId,
        keyTypeId: keyType.keyTypeId,
        seenCredentialIds: [...issuerStatusById.keys()],
        issuerStatusById,
        // service user の一覧は取得できている。キーを取得できなかった service user は scopes で除く
        complete: true,
        scopes: { byCredentialId: serviceUserIdByCredentialId, failed: apiKeys.failedServiceUserIds },
        now,
      })
    }

    // 今回見つからなかった Location をアーカイブする。取得に失敗した組織の分は対象から除く
    if (!noOrganizations) {
      result.deleted = await softDeleteMissingLocations(tx, {
        integrationId,
        seenIdentifiers,
        excludeConditions: failedOrganizationIds.map((id) =>
          notLike(identityLocations.identifier, `devin_secret:${escapeLikePattern(id)}:%`),
        ),
      })
    }

    result.summary = [
      {
        resource: 'devin_secrets',
        found: secrets.length,
        created: result.created,
        updated: result.updated,
        deleted: result.deleted,
      },
      ...(apiKeys
        ? [
            {
              resource: 'devin_service_user_api_keys',
              found: apiKeys.keys.length,
              credentialsCreated: result.credentialsCreated,
              credentialsUpdated: result.credentialsUpdated,
            },
          ]
        : []),
    ]
    return result
  })
}
