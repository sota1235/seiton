import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import { db, identityCredentials, resolveServiceKeyType, autoActivateForIntegration, isTenantServiceAccountOwnedBy } from '@seiton/db'
import { readAnthropicCredential } from '@seiton/credentials-db/reader'
import { anthropicApiKeysUrl, toCredentialName } from '@seiton/shared'
import type { ScanSummaryItem } from '@seiton/shared'
import { createAnthropicAuth } from './anthropic-auth'
import { AnthropicApiError, type DiscoveredAnthropicApiKey, fetchOrganizationApiKeys, fetchWorkspaceNames } from './anthropic-fetch'
import {
  scannedDetailsChanged,
  syncCredentialPresence,
  loadIntegrationOfType,
  SYSTEM_ACTOR,
  type ScanResult as BaseScanResult,
} from './scan-helpers'
import type { ScanLogCollector } from './scan-log-collector'

type ScanResult = BaseScanResult & { credentialsCreated: number }

/** サービスプリセット `Claude` の名前と、スキャナが列挙するキータイプ名（seed と一致させる） */
const ANTHROPIC_SERVICE_NAME = 'Claude'
const ANTHROPIC_API_KEY_TYPE_NAME = 'API Key'

type ScannedPermissions = {
  source: 'scanner'
  summary: 'anthropic-api-key'
  details: {
    status: string | null
    workspaceId: string | null
    workspaceName: string | null
    createdAt: string | null
    createdByUserId: string | null
  }
}

/** identity_credentials.permissions に記録するスキャン由来の詳細 */
function buildPermissions(key: DiscoveredAnthropicApiKey, workspaceName: string | null): ScannedPermissions {
  return {
    source: 'scanner',
    summary: 'anthropic-api-key',
    details: {
      status: key.status,
      workspaceId: key.workspaceId,
      workspaceName,
      createdAt: key.createdAt,
      createdByUserId: key.createdByUserId,
    },
  }
}

/**
 * キーのワークスペース名を解決する。
 *
 * ワークスペース一覧の取得に失敗した回（workspaceNames が null）は名前を解決できないが、
 * null で上書きすると失敗のたびに差分が発生して名前が消えたり戻ったりするため、既存行が
 * 同じワークスペースに属している場合に限り既存の名前を維持する（所属が変わっていれば
 * 古い名前を引き継がない）
 */
function resolveWorkspaceName(
  key: DiscoveredAnthropicApiKey,
  workspaceNames: Map<string, string> | null,
  existingDetails: Record<string, unknown> | undefined,
): string | null {
  if (!key.workspaceId) return null
  if (workspaceNames) return workspaceNames.get(key.workspaceId) ?? null
  const previousName = existingDetails?.['workspaceName']
  return existingDetails?.['workspaceId'] === key.workspaceId && typeof previousName === 'string' ? previousName : null
}

function buildSummary(found: number, credentialsCreated: number, credentialsUpdated: number): ScanSummaryItem[] {
  return [{ resource: 'anthropic_api_keys', found, credentialsCreated, credentialsUpdated }]
}

/** トークンは取得できたが Admin API に拒否されたときの案内。原因はルール側の権限にある */
function keylessForbiddenError(cause: AnthropicApiError): AnthropicApiError {
  return new AnthropicApiError(
    `${cause.message}。Claude Console で、ルールのスコープが org:admin、サービスアカウントの組織ロールが admin になっているかを確認してください`,
    cause.status,
  )
}

/**
 * Anthropic インテグレーションのスキャン（spec-inventory-lifecycle.md Phase D）。
 *
 * Admin API で組織の API キーを列挙し、`API Key` の Credential として登録する。
 * 「状態が取れる」クラス（§6.1）の第 1 号として、存在の同期に加えて issuer_status を
 * 毎スキャンで同期する。Location は作成しない（キーの設置先は Admin API からは分からない）。
 * status（台帳）や purpose 等の人間の編集項目には触れない。
 */
export async function scanAnthropicIntegration(
  integrationId: string,
  organizationId: string,
  collector: ScanLogCollector,
): Promise<ScanResult> {
  const integration = await loadIntegrationOfType(db, { integrationId, organizationId, type: 'anthropic', label: 'an Anthropic' })

  const dbCred = await readAnthropicCredential(integrationId, organizationId)
  if (!dbCred) {
    throw new Error('Anthropic integration credential is not configured')
  }

  // キーレス方式では、使うテナント SA がこの組織に払い出したものであることを必ず確かめる
  // （confused deputy 対策。gcp.ts と同じ理由。docs/specs/spec-anthropic-keyless.md §6）
  const isKeyless = dbCred.authMethod === 'workload_identity'
  if (isKeyless && !(await isTenantServiceAccountOwnedBy(organizationId, dbCred.serviceAccountEmail))) {
    throw new Error(
      'この組織で有効なテナントサービスアカウントではないため、スキャンを中止しました。接続の認証情報を保存し直してください',
    )
  }
  const anthropicAuth = createAnthropicAuth(dbCred)

  // Claude プリセットサービスを自動有効化（未有効化 or 無効化済みの場合）
  await autoActivateForIntegration(organizationId, 'anthropic', SYSTEM_ACTOR)

  collector.info(`Anthropic インテグレーション「${integration.displayName}」をスキャンします`)

  // API キー一覧の取得失敗は throw してスキャン全体を失敗させる（消失の誤記録を防ぐ）。
  // ワークスペース名は表示の補助なので、失敗（null）しても警告を残して継続する
  const [keys, workspaceNames] = await Promise.all([
    fetchOrganizationApiKeys(anthropicAuth).catch((err: unknown) => {
      throw isKeyless && err instanceof AnthropicApiError && err.status === 403 ? keylessForbiddenError(err) : err
    }),
    fetchWorkspaceNames(anthropicAuth),
  ])
  if (workspaceNames === null) {
    collector.warn('ワークスペース一覧の取得に失敗したため、API キーにワークスペース名を付与できません（キーの取り込みは継続します）')
  }
  collector.info(`API キー ${keys.length} 件を検出しました`)

  const resolved = await resolveServiceKeyType(organizationId, ANTHROPIC_SERVICE_NAME, ANTHROPIC_API_KEY_TYPE_NAME)
  if (!resolved) {
    collector.warn(
      'Claude サービスまたはキータイプ「API Key」を解決できないため、API キーの Credential 作成をスキップします（サービスプリセットの seed が未投入の可能性があります）',
    )
    return { found: keys.length, created: 0, updated: 0, deleted: 0, credentialsCreated: 0, summary: buildSummary(keys.length, 0, 0) }
  }

  return db.transaction(async (tx) => {
    const now = new Date()
    const result: ScanResult = { found: keys.length, created: 0, updated: 0, deleted: 0, credentialsCreated: 0 }
    let credentialsUpdated = 0

    // 突合対象（この組織の API Key 行）を 1 回で読み、メモリ上で引く（キーごとの SELECT にしない）
    const candidates = await tx.query.identityCredentials.findMany({
      where: and(
        eq(identityCredentials.organizationId, organizationId),
        eq(identityCredentials.keyTypeId, resolved.keyTypeId),
      ),
    })
    const byIssuerId = new Map<string, (typeof candidates)[number]>()
    const unlinkedByHint = new Map<string, (typeof candidates)[number]>()
    for (const row of candidates) {
      if (row.issuerCredentialId) byIssuerId.set(row.issuerCredentialId, row)
      else if (row.identifierHint) unlinkedByHint.set(row.identifierHint, row)
    }

    // 発行元に存在すると確認できた Credential の id と、発行元が返した状態
    const seenCredentialIds: string[] = []
    const issuerStatusById = new Map<string, string | null>()
    const configUrl = anthropicApiKeysUrl()

    for (const key of keys) {
      // 突合は Anthropic 側の ID（issuer_credential_id）で行う。名前は変更され得ないため使わない。
      // 見つからなければ、手動登録されていた同じキー（Console と同じ部分ヒントで登録済み・
      // 発行元 ID 未設定）を二重登録せず引き取る。以降は発行元 ID で突合される
      const matched = byIssuerId.get(key.apiKeyId)
      const adopted = !matched && key.partialKeyHint ? unlinkedByHint.get(key.partialKeyHint) : undefined
      const existing = matched ?? adopted
      const credentialId = existing?.id ?? createId()

      const existingPermissions = existing?.permissions as { source?: unknown; details?: Record<string, unknown> } | null | undefined
      const newPermissions = buildPermissions(key, resolveWorkspaceName(key, workspaceNames, existingPermissions?.details))

      if (!existing) {
        await tx.insert(identityCredentials).values({
          id: credentialId,
          organizationId,
          serviceId: resolved.serviceId,
          keyTypeId: resolved.keyTypeId,
          // 名前は作成時のみ自動生成する（以後はユーザーの編集を尊重し、スキャナは上書きしない）
          name: toCredentialName(key.name ?? key.apiKeyId),
          purpose: `Claude API Key: ${key.name ?? key.apiKeyId}`,
          permissions: newPermissions,
          sensitivityLevel: 'high',
          identifierHint: key.partialKeyHint,
          configUrl,
          enrichmentSource: 'scanner',
          enrichedBy: null,
          // 発行元 ID は突合キーなので作成時に持たせる（issuer_status は存在の同期ヘルパーが書く）
          issuerCredentialId: key.apiKeyId,
          createdAt: now,
          updatedAt: now,
        })
        result.credentialsCreated++
      } else {
        // 発行元の状態・所属に変更があれば permissions を上書き。ただし人間が書いた permissions
        // （手動登録・手入力の source）はスキャンの詳細で潰さない。configUrl が未設定ならバックフィル。
        // 引き取った手動行には突合キー（発行元 ID）を持たせる。purpose 等の人間の編集項目には触れない
        const scannerOwnsPermissions = existing.permissions === null || existingPermissions?.source === 'scanner'
        const permissionsChanged = scannerOwnsPermissions && scannedDetailsChanged(existing.permissions, newPermissions.details)
        const needsConfigUrlBackfill = !existing.configUrl
        const needsIssuerIdBackfill = adopted !== undefined

        if (permissionsChanged || needsConfigUrlBackfill || needsIssuerIdBackfill) {
          await tx
            .update(identityCredentials)
            .set({
              ...(permissionsChanged ? { permissions: newPermissions } : {}),
              ...(needsConfigUrlBackfill ? { configUrl } : {}),
              ...(needsIssuerIdBackfill ? { issuerCredentialId: key.apiKeyId } : {}),
              updatedAt: now,
            })
            .where(eq(identityCredentials.id, credentialId))
          credentialsUpdated++
        }
      }

      seenCredentialIds.push(credentialId)
      issuerStatusById.set(credentialId, key.status)
    }

    // 存在 + 状態の同期（spec-inventory-lifecycle.md §6.1「状態が取れる」クラス）。
    // 一覧の取得失敗・途中までの取得は throw 済みなので、ここに来た時点で取得は完全
    await syncCredentialPresence(tx, {
      organizationId,
      integrationId,
      keyTypeId: resolved.keyTypeId,
      seenCredentialIds,
      issuerStatusById,
      complete: true,
      now,
    })

    result.summary = buildSummary(keys.length, result.credentialsCreated, credentialsUpdated)
    return result
  })
}
