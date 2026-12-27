import { createId } from '@paralleldrive/cuid2'
import { and, eq, sql } from 'drizzle-orm'
import { db, identityCredentials, resolveServiceKeyType, autoActivateForIntegration } from '@seiton/db'
import { readOpenAICredential } from '@seiton/credentials-db/reader'
import {
  openaiAdminKeysUrl,
  openaiApiKeysUrl,
  openaiKeyHintsMatch,
  openaiPartialKeyHint,
  toCredentialName,
} from '@seiton/shared'
import type { ScanSummaryItem } from '@seiton/shared'
import { mapWithConcurrency } from './concurrency'
import {
  type DiscoveredOpenAIKey,
  type DiscoveredOpenAIProjectKey,
  type OpenAIProject,
  fetchAdminApiKeys,
  fetchProjectApiKeys,
  fetchProjects,
} from './openai-fetch'
import {
  issuerExpiryChanged,
  loadIntegrationOfType,
  scannedDetailsChanged,
  shouldUpdateLastUsedAt,
  syncCredentialPresence,
  SYSTEM_ACTOR,
  type ScanResult as BaseScanResult,
} from './scan-helpers'
import type { ScanLogCollector } from './scan-log-collector'
import { logScannerError } from './scanner-error'

type ScanResult = BaseScanResult & { credentialsCreated: number }
type Tx = Parameters<Parameters<(typeof db)['transaction']>[0]>[0]

/** サービスプリセット `OpenAI` の名前と、スキャナが列挙するキータイプ名（seed と一致させる） */
const OPENAI_SERVICE_NAME = 'OpenAI'
const PROJECT_API_KEY_TYPE_NAME = 'Project API Key'
const ADMIN_API_KEY_TYPE_NAME = 'Admin API Key'

/** キー一覧を並行して取得するプロジェクト数（管理 API のレート制限を避けるため控えめにする） */
const PROJECT_FETCH_CONCURRENCY = 4

/** identity_credentials.purpose の上限 */
const PURPOSE_MAX_LENGTH = 500

/** 登録するキー 1 件（OpenAI の応答を、キーの種別によらない形に揃えたもの） */
type KeyToSync = {
  key: DiscoveredOpenAIKey
  /** permissions.details に記録するスキャン由来の詳細 */
  details: Record<string, string | null>
  /** 既存の行がなくても新規作成しない（seiton が預かっているキー自身など） */
  skipCreate: boolean
}

type SyncKeysResult = {
  created: number
  updated: number
  /** 発行元のキー ID → Credential の id */
  credentialIdByKeyId: Map<string, string>
}

function ownerDetails(key: DiscoveredOpenAIKey) {
  return {
    createdAt: key.createdAt?.toISOString() ?? null,
    ownerType: key.ownerType,
    ownerId: key.ownerId,
    ownerName: key.ownerName,
  }
}

/**
 * 発行元のキーを Credential として作成・更新する。
 * status（台帳）や purpose 等の人間の編集項目には触れない。
 */
async function syncKeys(
  tx: Tx,
  params: {
    organizationId: string
    keyType: { serviceId: string; keyTypeId: string }
    summary: string
    purposeLabel: string
    configUrl: string
    items: KeyToSync[]
    now: Date
  },
): Promise<SyncKeysResult> {
  const { organizationId, keyType, configUrl, now } = params
  const result: SyncKeysResult = { created: 0, updated: 0, credentialIdByKeyId: new Map() }

  // 突合対象（この組織の同じキータイプの行）を 1 回で読み、メモリ上で引く
  const candidates = await tx.query.identityCredentials.findMany({
    where: and(
      eq(identityCredentials.organizationId, organizationId),
      eq(identityCredentials.keyTypeId, keyType.keyTypeId),
    ),
  })
  const byIssuerId = new Map(candidates.flatMap((row) => (row.issuerCredentialId ? [[row.issuerCredentialId, row] as const] : [])))
  const unlinked = candidates.filter((row) => !row.issuerCredentialId && row.identifierHint)

  for (const { key, details, skipCreate } of params.items) {
    // ページの境目で同じキーが 2 回返っても二重登録しない
    if (result.credentialIdByKeyId.has(key.keyId)) continue

    // 突合は OpenAI 側の ID で行う。見つからなければ、発行元 ID が未設定で識別ヒントの合う行
    // （手動登録した行・預かった Admin API Key の管理行）を引き取る。1 行を 2 つのキーに使い回さない
    let existing = byIssuerId.get(key.keyId)
    let adopted = false
    if (!existing && key.hint) {
      const hint = key.hint
      const index = unlinked.findIndex((row) => openaiKeyHintsMatch(row.identifierHint!, hint))
      if (index !== -1) {
        existing = unlinked.splice(index, 1)[0]
        adopted = true
      }
    }

    const permissions = { source: 'scanner', summary: params.summary, details }

    if (!existing) {
      if (skipCreate) continue
      const credentialId = createId()
      const label = key.name || key.keyId
      await tx.insert(identityCredentials).values({
        id: credentialId,
        organizationId,
        serviceId: keyType.serviceId,
        keyTypeId: keyType.keyTypeId,
        // 名前は作成時のみ自動生成する（以後はユーザーの編集を尊重し、スキャナは上書きしない）
        name: toCredentialName(label),
        purpose: `${params.purposeLabel}: ${label}`.slice(0, PURPOSE_MAX_LENGTH),
        permissions,
        sensitivityLevel: 'high',
        identifierHint: key.hint,
        issuerExpiresAt: key.expiresAt,
        lastUsedAt: key.lastUsedAt,
        configUrl,
        enrichmentSource: 'scanner',
        enrichedBy: null,
        issuerCredentialId: key.keyId,
        createdAt: now,
        updatedAt: now,
      })
      result.created++
      result.credentialIdByKeyId.set(key.keyId, credentialId)
      continue
    }

    // 人間が書いた permissions（手動登録・手入力の source）はスキャンの詳細で潰さない
    const scannerOwnsPermissions =
      existing.permissions === null || (existing.permissions as { source?: unknown }).source === 'scanner'
    const updates: Partial<typeof identityCredentials.$inferInsert> = {
      ...(scannerOwnsPermissions && scannedDetailsChanged(existing.permissions, details) ? { permissions } : {}),
      ...(!existing.configUrl ? { configUrl } : {}),
      ...(issuerExpiryChanged(existing.issuerExpiresAt, key.expiresAt) ? { issuerExpiresAt: key.expiresAt } : {}),
      ...(shouldUpdateLastUsedAt(existing.lastUsedAt, key.lastUsedAt) ? { lastUsedAt: key.lastUsedAt } : {}),
      ...(adopted ? { issuerCredentialId: key.keyId } : {}),
    }
    if (Object.keys(updates).length > 0) {
      await tx
        .update(identityCredentials)
        .set({ ...updates, updatedAt: now })
        .where(eq(identityCredentials.id, existing.id))
      result.updated++
    }
    result.credentialIdByKeyId.set(key.keyId, existing.id)
  }

  return result
}

type ProjectKeys = { project: OpenAIProject; keys: DiscoveredOpenAIProjectKey[] }

/**
 * 全プロジェクトのキーを取得する。一部のプロジェクトだけ失敗した場合は、警告を残して残りを続ける。
 * 全プロジェクトで失敗した場合は権限不足などの設定の問題なので、スキャン自体を失敗させる
 */
async function fetchAllProjectKeys(
  adminApiKey: string,
  projects: OpenAIProject[],
  collector: ScanLogCollector,
): Promise<{ fetched: ProjectKeys[]; failedProjectIds: string[] }> {
  type Outcome = ProjectKeys | { project: OpenAIProject; error: unknown }
  const outcomes = await mapWithConcurrency(projects, PROJECT_FETCH_CONCURRENCY, async (project): Promise<Outcome> => {
    try {
      return { project, keys: await fetchProjectApiKeys(adminApiKey, project.id) }
    } catch (error) {
      return { project, error }
    }
  })

  const fetched: ProjectKeys[] = []
  const failures: { project: OpenAIProject; error: unknown }[] = []
  for (const outcome of outcomes) {
    if ('keys' in outcome) fetched.push(outcome)
    else failures.push(outcome)
  }

  const [firstFailure] = failures
  if (firstFailure && fetched.length === 0) throw firstFailure.error
  for (const { project, error } of failures) {
    logScannerError(`fetching API keys of OpenAI project ${project.name ?? project.id}`, error, collector)
  }
  return { fetched, failedProjectIds: failures.map(({ project }) => project.id) }
}

/**
 * OpenAI インテグレーションのスキャン。
 *
 * Admin API で全プロジェクトの API キーと組織の Admin API Key を列挙し、Credential として登録する。
 * Location は作成しない（キーの設置先は Admin API からは分からない）。
 *
 * - Project API Key: 「状態が取れる」クラス。issuer_status を毎スキャンで同期する。消失の判定は
 *   プロジェクト単位で行う（spec-inventory-lifecycle.md §6）
 * - Admin API Key: 一覧に状態が含まれないため「存在が取れる」クラス
 */
export async function scanOpenAIIntegration(
  integrationId: string,
  organizationId: string,
  collector: ScanLogCollector,
): Promise<ScanResult> {
  const integration = await loadIntegrationOfType(db, { integrationId, organizationId, type: 'openai', label: 'an OpenAI' })

  const dbCred = await readOpenAICredential(integrationId, organizationId)
  if (!dbCred) {
    throw new Error('OpenAI integration credential is not configured')
  }
  const { adminApiKey } = dbCred

  // OpenAI プリセットサービスを自動有効化（未有効化 or 無効化済みの場合）
  await autoActivateForIntegration(organizationId, 'openai', SYSTEM_ACTOR)

  collector.info(`OpenAI インテグレーション「${integration.displayName}」をスキャンします`)

  // プロジェクト一覧の取得失敗は throw してスキャン全体を失敗させる（消失の誤記録を防ぐ）
  const projects = await fetchProjects(adminApiKey)
  const { fetched, failedProjectIds } = await fetchAllProjectKeys(adminApiKey, projects, collector)
  const projectKeys = fetched.flatMap(({ project, keys }) => keys.map((key) => ({ project, key })))

  let adminKeys: DiscoveredOpenAIKey[] | null = null
  try {
    adminKeys = await fetchAdminApiKeys(adminApiKey)
  } catch (err) {
    logScannerError('fetching OpenAI admin API keys', err, collector)
  }

  collector.info(
    `プロジェクト ${projects.length} 件から API キー ${projectKeys.length} 件、Admin API Key ${adminKeys?.length ?? 0} 件を検出しました`,
  )

  const found = projectKeys.length + (adminKeys?.length ?? 0)
  const buildSummary = (project?: SyncKeysResult, admin?: SyncKeysResult): ScanSummaryItem[] => [
    {
      resource: 'openai_project_api_keys',
      found: projectKeys.length,
      credentialsCreated: project?.created ?? 0,
      credentialsUpdated: project?.updated ?? 0,
    },
    {
      resource: 'openai_admin_api_keys',
      found: adminKeys?.length ?? 0,
      credentialsCreated: admin?.created ?? 0,
      credentialsUpdated: admin?.updated ?? 0,
    },
  ]

  const [projectKeyType, adminKeyType] = await Promise.all([
    resolveServiceKeyType(organizationId, OPENAI_SERVICE_NAME, PROJECT_API_KEY_TYPE_NAME),
    resolveServiceKeyType(organizationId, OPENAI_SERVICE_NAME, ADMIN_API_KEY_TYPE_NAME),
  ])
  if (!projectKeyType || !adminKeyType) {
    collector.warn(
      'OpenAI サービスまたはキータイプを解決できないため、API キーの Credential 作成をスキップします（サービスプリセットの seed が未投入の可能性があります）',
    )
    return { found, created: 0, updated: 0, deleted: 0, credentialsCreated: 0, summary: buildSummary() }
  }

  // 預かっている Admin API Key 自身は管理 Credential として登録済みなので、新規作成しない。
  // 一覧のどれが自分か分からない回に作成すると二重登録が残るため、その回は作成をすべて見送る
  const selfHint = openaiPartialKeyHint(adminApiKey)
  const isSelf = (key: DiscoveredOpenAIKey) =>
    selfHint !== null && key.hint !== null && openaiKeyHintsMatch(selfHint, key.hint)
  const selfResolved = adminKeys?.some(isSelf) ?? false
  if (adminKeys && !selfResolved) {
    collector.warn(
      'スキャンに使用している Admin API Key 自身を一覧から特定できなかったため、二重登録を避けるべく今回の Admin API Key の Credential 作成をスキップします',
    )
  }

  return db.transaction(async (tx) => {
    // 同じ OpenAI の組織に複数のインテグレーションを接続していると、スキャンが並行して
    // 同じ新しいキーを二重登録し得る。突合と作成を組織ごとに直列にする（コミットで解放される）
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${`openai-scan:${organizationId}`}, 0))`)

    const now = new Date()

    const projectResult = await syncKeys(tx, {
      organizationId,
      keyType: projectKeyType,
      summary: 'openai-project-api-key',
      purposeLabel: 'OpenAI Project API Key',
      configUrl: openaiApiKeysUrl(),
      items: projectKeys.map(({ project, key }) => ({
        key,
        details: {
          ...ownerDetails(key),
          status: key.status,
          projectId: project.id,
          projectName: project.name,
          ownerProjectAccess: key.ownerProjectAccess,
        },
        skipCreate: false,
      })),
      now,
    })

    const issuerStatusById = new Map<string, string | null>()
    const projectByCredentialId = new Map<string, string>()
    for (const { project, key } of projectKeys) {
      const credentialId = projectResult.credentialIdByKeyId.get(key.keyId)
      if (!credentialId) continue
      issuerStatusById.set(credentialId, key.status)
      projectByCredentialId.set(credentialId, project.id)
    }
    await syncCredentialPresence(tx, {
      organizationId,
      integrationId,
      keyTypeId: projectKeyType.keyTypeId,
      seenCredentialIds: [...projectResult.credentialIdByKeyId.values()],
      issuerStatusById,
      complete: true,
      scopes: { byCredentialId: projectByCredentialId, failed: failedProjectIds },
      now,
    })

    let adminResult: SyncKeysResult | undefined
    if (adminKeys) {
      adminResult = await syncKeys(tx, {
        organizationId,
        keyType: adminKeyType,
        summary: 'openai-admin-api-key',
        purposeLabel: 'OpenAI Admin API Key',
        configUrl: openaiAdminKeysUrl(),
        items: adminKeys.map((key) => ({
          key,
          details: ownerDetails(key),
          skipCreate: !selfResolved || isSelf(key),
        })),
        now,
      })
      await syncCredentialPresence(tx, {
        organizationId,
        integrationId,
        keyTypeId: adminKeyType.keyTypeId,
        seenCredentialIds: [...adminResult.credentialIdByKeyId.values()],
        // 使用中のキーが見当たらない一覧は正しく読めていない（伏せ字の形式が変わった等）とみなし、
        // 居なかったキーを消失扱いにしない
        complete: selfResolved,
        now,
      })
    }

    return {
      found,
      created: 0,
      updated: 0,
      deleted: 0,
      credentialsCreated: projectResult.created + (adminResult?.created ?? 0),
      summary: buildSummary(projectResult, adminResult),
    }
  })
}
