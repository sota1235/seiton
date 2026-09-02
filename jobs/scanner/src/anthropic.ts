import { createId } from '@paralleldrive/cuid2'
import { and, eq, isNull } from 'drizzle-orm'
import { db, identityCredentials, integrations, resolveServiceKeyType, autoActivateForIntegration } from '@seiton/db'
import { readAnthropicCredential } from '@seiton/credentials-db/reader'
import { anthropicApiKeysUrl } from '@seiton/shared'
import type { ScanSummaryItem } from '@seiton/shared'
import { type DiscoveredAnthropicApiKey, fetchOrganizationApiKeys, fetchWorkspaceNames } from './anthropic-fetch'
import { type IssuerState, syncCredentialPresence } from './scan-helpers'
import type { ScanLogCollector } from './scan-log-collector'

type ScanResult = {
  found: number
  created: number
  updated: number
  deleted: number
  credentialsCreated: number
  /** リソース種別ごとの内訳（scan_logs.summary に記録される） */
  summary?: ScanSummaryItem[]
}

/** サービスプリセット `Claude` の名前と、スキャナが列挙するキータイプ名（seed と一致させる） */
const ANTHROPIC_SERVICE_NAME = 'Claude'
const ANTHROPIC_API_KEY_TYPE_NAME = 'API Key'

/**
 * identity_credentials.permissions に記録するスキャン由来の詳細。
 *
 * ワークスペース一覧の取得に失敗した回は名前を解決できないが、null で上書きすると
 * 失敗のたびに「更新」が発生して名前が消えたり戻ったりするため、既存の名前を維持する
 */
function buildPermissions(
  key: DiscoveredAnthropicApiKey,
  workspaceNames: Map<string, string>,
  fallbackWorkspaceName: string | null,
) {
  return {
    source: 'scanner',
    summary: 'anthropic-api-key',
    details: {
      status: key.status,
      workspaceId: key.workspaceId,
      workspaceName: key.workspaceId ? (workspaceNames.get(key.workspaceId) ?? fallbackWorkspaceName) : null,
      createdAt: key.createdAt,
      createdByUserId: key.createdByUserId,
    },
  }
}

/**
 * Anthropic インテグレーションのスキャン（spec-inventory-lifecycle.md Phase D）。
 *
 * Admin API で組織の API キーを列挙し、`API Key` の Credential として登録する。
 * 「状態が取れる」クラス（§6.1）の第 1 号として、存在の同期に加えて issuer_status /
 * issuer_credential_id を毎スキャンで同期する。Location は作成しない（キーの設置先は
 * Admin API からは分からない）。status（台帳）や purpose 等の人間の編集項目には触れない。
 */
export async function scanAnthropicIntegration(
  integrationId: string,
  organizationId: string,
  collector: ScanLogCollector,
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

  if (integration.type !== 'anthropic') {
    throw new Error(`Integration ${integrationId} is not an Anthropic integration`)
  }

  const dbCred = await readAnthropicCredential(integrationId, organizationId)
  if (!dbCred) {
    throw new Error('Anthropic integration credential is not configured')
  }
  const { adminApiKey } = dbCred

  // Claude プリセットサービスを自動有効化（未有効化 or 無効化済みの場合）
  await autoActivateForIntegration(organizationId, 'anthropic', {
    actorType: 'system',
    actorId: null,
  })

  collector.info(`Anthropic インテグレーション「${integration.displayName}」をスキャンします`)

  // API キー一覧の取得失敗は throw してスキャン全体を失敗させる（消失の誤記録を防ぐ）。
  // ワークスペース名は表示の補助なので、失敗しても警告を残して継続する
  let workspaceFetchFailed = false
  const [keys, workspaceNames] = await Promise.all([
    fetchOrganizationApiKeys(adminApiKey),
    fetchWorkspaceNames(adminApiKey, () => { workspaceFetchFailed = true }),
  ])
  if (workspaceFetchFailed) {
    collector.warn('ワークスペース一覧の取得に失敗したため、API キーにワークスペース名を付与できません（キーの取り込みは継続します）')
  }
  collector.info(`API キー ${keys.length} 件を検出しました`)

  const resolved = await resolveServiceKeyType(organizationId, ANTHROPIC_SERVICE_NAME, ANTHROPIC_API_KEY_TYPE_NAME)
  if (!resolved) {
    collector.warn('Claude サービスが有効化されていないため、API キーの Credential 作成をスキップします')
    return {
      found: keys.length,
      created: 0,
      updated: 0,
      deleted: 0,
      credentialsCreated: 0,
      summary: [{ resource: 'anthropic_api_keys', found: keys.length, credentialsCreated: 0, credentialsUpdated: 0 }],
    }
  }

  return db.transaction(async (tx) => {
    const result: ScanResult = { found: keys.length, created: 0, updated: 0, deleted: 0, credentialsCreated: 0 }
    let credentialsUpdated = 0

    // 発行元に存在すると確認できた Credential の id と、発行元が返した状態
    const seenCredentialIds: string[] = []
    const issuerStateById = new Map<string, IssuerState>()
    const configUrl = anthropicApiKeysUrl()

    for (const key of keys) {
      // 突合は Anthropic 側の ID（issuer_credential_id）で行う。名前は変更され得るため使わない
      let existing = await tx.query.identityCredentials.findFirst({
        where: and(
          eq(identityCredentials.organizationId, organizationId),
          eq(identityCredentials.keyTypeId, resolved.keyTypeId),
          eq(identityCredentials.issuerCredentialId, key.apiKeyId),
        ),
      })

      // 手動登録されていた同じキー（Console と同じ部分ヒントで登録済み・発行元 ID 未設定）は
      // 二重登録せず引き取る。以降は発行元 ID で突合される
      if (!existing && key.partialKeyHint) {
        existing = await tx.query.identityCredentials.findFirst({
          where: and(
            eq(identityCredentials.organizationId, organizationId),
            eq(identityCredentials.keyTypeId, resolved.keyTypeId),
            eq(identityCredentials.identifierHint, key.partialKeyHint),
            isNull(identityCredentials.issuerCredentialId),
          ),
        })
      }

      // 取得失敗の回だけ、既存行が持つワークスペース名を引き継ぐ（所属が変わった場合は名前も変わるため、
      // 取得できた回は必ず今回の値で上書きする）
      const existingDetails = (existing?.permissions as { details?: Record<string, unknown> } | null)?.details
      const previousWorkspaceName =
        workspaceFetchFailed && typeof existingDetails?.['workspaceName'] === 'string'
          ? existingDetails['workspaceName']
          : null
      const newPermissions = buildPermissions(key, workspaceNames, previousWorkspaceName)

      if (!existing) {
        const credentialId = createId()
        await tx.insert(identityCredentials).values({
          id: credentialId,
          organizationId,
          serviceId: resolved.serviceId,
          keyTypeId: resolved.keyTypeId,
          purpose: `Claude API Key: ${key.name ?? key.apiKeyId}`,
          permissions: newPermissions,
          sensitivityLevel: 'high',
          identifierHint: key.partialKeyHint,
          configUrl,
          enrichmentSource: 'scanner',
          enrichedBy: null,
          // 発行元 ID は突合キーなので作成時に持たせる（issuer_status は存在の同期ヘルパーが書く）
          issuerCredentialId: key.apiKeyId,
        })
        result.credentialsCreated++
        seenCredentialIds.push(credentialId)
      } else {
        seenCredentialIds.push(existing.id)
        // 発行元の状態・所属に変更があれば上書き。configUrl が未設定ならバックフィル。
        // purpose 等の人間の編集項目には触れない
        const existingPermissions = existing.permissions as Record<string, unknown> | null
        const permissionsChanged = JSON.stringify(existingPermissions?.details) !== JSON.stringify(newPermissions.details)
        const needsConfigUrlBackfill = !existing.configUrl

        if (permissionsChanged || needsConfigUrlBackfill) {
          await tx
            .update(identityCredentials)
            .set({
              ...(permissionsChanged ? { permissions: newPermissions } : {}),
              ...(needsConfigUrlBackfill ? { configUrl } : {}),
              updatedAt: new Date(),
            })
            .where(eq(identityCredentials.id, existing.id))
          credentialsUpdated++
        }
      }

      issuerStateById.set(seenCredentialIds[seenCredentialIds.length - 1]!, {
        issuerStatus: key.status,
        issuerCredentialId: key.apiKeyId,
      })
    }

    // 存在 + 状態の同期（spec-inventory-lifecycle.md §6.1「状態が取れる」クラス）。
    // 一覧の取得失敗は throw 済みなので、ここに来た時点で取得は完全
    await syncCredentialPresence(tx, {
      organizationId,
      integrationId,
      keyTypeId: resolved.keyTypeId,
      seenCredentialIds,
      issuerStateById,
      complete: true,
    })

    result.summary = [
      {
        resource: 'anthropic_api_keys',
        found: keys.length,
        credentialsCreated: result.credentialsCreated,
        credentialsUpdated,
      },
    ]

    return result
  })
}
