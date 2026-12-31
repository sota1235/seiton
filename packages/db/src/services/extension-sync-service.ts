import { and, eq, inArray } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import type {
  SyncCandidate,
  SyncPreviewItem,
  SyncPreviewResult,
  SyncApplyResult,
} from '@seiton/shared'
import { EXTENSION_SYNC_LIMITS, SECRET_LIKE_PATTERN, toCredentialName } from '@seiton/shared'
import { db } from '../index'
import { identityCredentials } from '../schema/identity-credentials'
import { credentialSyncRecords } from '../schema/credential-sync-records'
import { services } from '../schema/services'
import type { HumanActor } from '../actor'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { insertCredentialAdminsInTx } from './credential-service'
import { isUniqueViolation } from './db-errors'

export type PreviewCredentialSyncParams = {
  organizationId: string
  servicePresetName: string
  source: string
  candidates: SyncCandidate[]
  /** 読み取れなかった行がある。true なら、候補にないキーを「消失」と判定しない */
  partial?: boolean | undefined
  /** 1 件だけを表示する詳細ページから読み取った。同期済みのキーの更新だけを受け付ける */
  detailPage?: boolean | undefined
}

export type ApplyCredentialSyncParams = PreviewCredentialSyncParams & {
  actor: HumanActor
  adapterVersion: number
  approvedExternalIds: string[]
}

export class ExtensionSyncError extends Error {
  constructor(
    message: string,
    public readonly code:
      | 'SERVICE_NOT_ACTIVATED'
      | 'KEY_TYPE_NOT_FOUND'
      | 'HINT_REJECTED'
      | 'BATCH_TOO_LARGE'
      | 'DUPLICATE'
      | 'NOT_SYNCED'
      | 'AMBIGUOUS',
  ) {
    super(message)
    this.name = 'ExtensionSyncError'
  }
}

// identifier_hint はサニタイズ済みの末尾数文字（英数字のみ・最大8文字）しか受け付けない。
// シークレット全文が混入するバグ・攻撃への最終防衛線（拡張側の branded type /
// sanitize / Zod strict に続く4層目）
const SAFE_HINT_PATTERN = /^[A-Za-z0-9]{1,8}$/

function assertHintsSafe(candidates: SyncCandidate[]): void {
  for (const candidate of candidates) {
    if (candidate.capabilities?.some((text) => SECRET_LIKE_PATTERN.test(text))) {
      throw new ExtensionSyncError(
        `capabilities rejected for externalId=${candidate.externalId}: looks like a secret`,
        'HINT_REJECTED',
      )
    }
    if (candidate.identifierHint !== null && !SAFE_HINT_PATTERN.test(candidate.identifierHint)) {
      throw new ExtensionSyncError(
        `identifierHint rejected for externalId=${candidate.externalId}: hints must be short masked suffixes`,
        'HINT_REJECTED',
      )
    }
  }
}

function assertBatchSize(candidates: SyncCandidate[]): void {
  if (candidates.length > EXTENSION_SYNC_LIMITS.MAX_CANDIDATES) {
    throw new ExtensionSyncError(
      `Too many candidates: ${candidates.length} > ${EXTENSION_SYNC_LIMITS.MAX_CANDIDATES}`,
      'BATCH_TOO_LARGE',
    )
  }
}

async function resolveActiveService(organizationId: string, servicePresetName: string) {
  const service = await db.query.services.findFirst({
    where: and(
      eq(services.organizationId, organizationId),
      eq(services.name, servicePresetName),
      eq(services.isActive, true),
    ),
    with: {
      keyTypes: true,
    },
  })

  if (!service) {
    throw new ExtensionSyncError(
      `Service "${servicePresetName}" is not activated for this organization`,
      'SERVICE_NOT_ACTIVATED',
    )
  }

  return service
}

/** 候補中の keyTypeName をすべて keyTypeId に解決する。未知の keyType はエラー */
function resolveKeyTypeIds(
  service: Awaited<ReturnType<typeof resolveActiveService>>,
  candidates: SyncCandidate[],
): Map<string, string> {
  const keyTypeIdByName = new Map<string, string>()
  for (const candidate of candidates) {
    if (keyTypeIdByName.has(candidate.keyTypeName)) continue
    const keyType = service.keyTypes.find((kt) => kt.name === candidate.keyTypeName)
    if (!keyType) {
      throw new ExtensionSyncError(
        `Key type "${candidate.keyTypeName}" not found for service "${service.name}"`,
        'KEY_TYPE_NOT_FOUND',
      )
    }
    keyTypeIdByName.set(candidate.keyTypeName, keyType.id)
  }
  return keyTypeIdByName
}

type SyncRecordRow = typeof credentialSyncRecords.$inferSelect

async function loadSyncRecords(
  organizationId: string,
  serviceId: string,
  source: string,
): Promise<SyncRecordRow[]> {
  return db.query.credentialSyncRecords.findMany({
    where: and(
      eq(credentialSyncRecords.organizationId, organizationId),
      eq(credentialSyncRecords.serviceId, serviceId),
      eq(credentialSyncRecords.source, source),
    ),
  })
}

/**
 * 詳細ページの候補が、同期済みのキー 1 件に決まるかを確かめる。同名のキーは一覧の並び順で
 * `#2` のような番号が付くが、詳細ページからはどれか分からず、別のキーにリンクを付けてしまう
 */
function assertDetailPageTarget(params: PreviewCredentialSyncParams, records: SyncRecordRow[]): void {
  if (!params.detailPage) return
  for (const { externalId, displayName } of params.candidates) {
    if (!records.some((r) => r.externalId === externalId)) {
      throw new ExtensionSyncError(
        `「${displayName}」はまだ同期されていません。先に一覧のページをスキャンして同期してください。`,
        'NOT_SYNCED',
      )
    }
    const hasSameName = records.some(
      (r) => r.disappearedAt === null && r.externalId.startsWith(`${externalId}#`)
        && /^\d+$/.test(r.externalId.slice(externalId.length + 1)),
    )
    if (hasSameName) {
      throw new ExtensionSyncError(
        `「${displayName}」という名前のキーが複数あり、どれか区別できません。名前を分けてから、一覧のページを同期し直してください。`,
        'AMBIGUOUS',
      )
    }
  }
}

/**
 * 候補と名前が同じ credential のうち、同じ種類のページから同期済みのもの。
 * 個人用のページは利用者ごとに source が分かれる（`notion-pat:<userId>`）ため、`:` より前で比べる。
 * ほかの人の同名のトークンも、入れ替えのために作った同名のトークンも、別のキーであって重複ではない
 */
async function findCredentialsSyncedFromSamePage(
  params: PreviewCredentialSyncParams,
  credentialIds: string[],
): Promise<string[]> {
  if (credentialIds.length === 0) return []
  const records = await db.query.credentialSyncRecords.findMany({
    where: and(
      eq(credentialSyncRecords.organizationId, params.organizationId),
      inArray(credentialSyncRecords.credentialId, credentialIds),
    ),
  })
  const pageOf = (source: string) => source.split(':')[0]
  return records.filter((r) => pageOf(r.source) === pageOf(params.source)).map((r) => r.credentialId)
}

/** permissions に記録する形。画面の表示に合わせ、スキャナが取得した権限と同じ構造にする */
function toPermissions(capabilities: string[]) {
  return {
    source: 'scanner',
    summary: capabilities.join('、').slice(0, 200),
    details: { capabilities },
  }
}

/** 権限が前回の同期から変わったか。人が書いた権限（source: manual）は上書きしない */
function permissionsChanged(capabilities: string[] | undefined, existing: unknown): boolean {
  if (!capabilities?.length) return false
  if (existing === null || existing === undefined) return true
  const { source, details } = existing as { source?: unknown; details?: { capabilities?: unknown } }
  return source === 'scanner' && JSON.stringify(details?.capabilities) !== JSON.stringify(capabilities)
}

/** 最終使用日。タイムゾーンで日付がずれて毎回差分になるのを避け、UTC の 0 時に揃える */
function toLastUsedAt(lastUsedOn: string | undefined): Date | null {
  return lastUsedOn ? new Date(`${lastUsedOn}T00:00:00Z`) : null
}

/**
 * 設定ページの URL を置き換えるか。一覧ページの URL しか分からない同期で、
 * 詳細ページから登録したリンク（一覧の URL の下の階層）を一覧に戻さない。
 * ただし、一度消えたキーは同じ名前で作り直されたものかもしれず、前のリンクは使えない
 */
function configUrlChanged(next: string | null, current: string | null, reappeared: boolean): boolean {
  if (next === null || next === current) return false
  if (reappeared) return true
  if (current === null || !URL.canParse(current) || !URL.canParse(next)) return true
  const [from, to] = [new URL(current), new URL(next)]
  return from.origin !== to.origin || !from.pathname.startsWith(`${to.pathname.replace(/\/+$/, '')}/`)
    || from.pathname.replace(/\/+$/, '') === to.pathname.replace(/\/+$/, '')
}

/** 同期済み credential の機械管理フィールド差分。人が編集する purpose 等は対象外 */
function diffMachineFields(
  candidate: SyncCandidate,
  credential: {
    identifierHint: string | null
    configUrl: string | null
    permissions: unknown
    lastUsedAt: Date | null
  },
  record: SyncRecordRow,
): string[] {
  const changed: string[] = []
  if (candidate.identifierHint !== null && candidate.identifierHint !== credential.identifierHint) {
    changed.push('identifierHint')
  }
  if (configUrlChanged(candidate.configUrl, credential.configUrl, record.disappearedAt !== null)) {
    changed.push('configUrl')
  }
  if (permissionsChanged(candidate.capabilities, credential.permissions)) {
    changed.push('permissions')
  }
  // 最終使用日は前に進んだときだけ更新する（巻き戻さない・消さない）
  const lastUsedAt = toLastUsedAt(candidate.lastUsedOn)
  if (lastUsedAt && (!credential.lastUsedAt || lastUsedAt > credential.lastUsedAt)) {
    changed.push('lastUsedAt')
  }
  if (candidate.displayName !== record.displayName) {
    changed.push('displayName')
  }
  if (record.disappearedAt !== null) {
    changed.push('reappeared')
  }
  return changed
}

/**
 * 同期候補と既存データの差分を計算する（読み取り専用）。
 * 拡張の popup がこの結果をプレビュー表示し、ユーザーが承認した候補のみ
 * applyCredentialSync で書き込む
 */
export async function previewCredentialSync(
  params: PreviewCredentialSyncParams,
): Promise<SyncPreviewResult> {
  assertBatchSize(params.candidates)
  assertHintsSafe(params.candidates)

  const service = await resolveActiveService(params.organizationId, params.servicePresetName)
  const keyTypeIdByName = resolveKeyTypeIds(service, params.candidates)
  const records = await loadSyncRecords(params.organizationId, service.id, params.source)
  assertDetailPageTarget(params, records)
  const recordByExternalId = new Map(records.map((r) => [r.externalId, r]))

  const linkedCredentialIds = records.map((r) => r.credentialId)
  const linkedCredentials = linkedCredentialIds.length
    ? await db.query.identityCredentials.findMany({
        where: and(
          eq(identityCredentials.organizationId, params.organizationId),
          inArray(identityCredentials.id, linkedCredentialIds),
        ),
      })
    : []
  const credentialById = new Map(linkedCredentials.map((c) => [c.id, c]))

  // 登録済み credential との重複疑いヒューリスティック:
  // 同一サービス・同一 keyType で identifier_hint が同じもの、hint が画面に出ない候補は名前が同じものを警告する。
  // どちらも衝突し得るため正本にはせず、あくまで人が判断するための警告に留める
  const newCandidateHints = params.candidates
    .filter((c) => !recordByExternalId.has(c.externalId) && c.identifierHint !== null)
    .map((c) => c.identifierHint as string)
  const hintMatches = newCandidateHints.length
    ? await db.query.identityCredentials.findMany({
        where: and(
          eq(identityCredentials.organizationId, params.organizationId),
          eq(identityCredentials.serviceId, service.id),
          inArray(identityCredentials.identifierHint, newCandidateHints),
        ),
      })
    : []
  const newCandidateNames = params.candidates
    .filter((c) => !recordByExternalId.has(c.externalId) && c.identifierHint === null)
    .flatMap((c) => toCredentialName(c.displayName) ?? [])
  const nameMatches = newCandidateNames.length
    ? await db.query.identityCredentials.findMany({
        where: and(
          eq(identityCredentials.organizationId, params.organizationId),
          eq(identityCredentials.serviceId, service.id),
          inArray(identityCredentials.name, newCandidateNames),
        ),
      })
    : []
  const syncedCredentialIds = new Set([
    ...linkedCredentialIds,
    ...(await findCredentialsSyncedFromSamePage(params, nameMatches.map((c) => c.id))),
  ])

  const items: SyncPreviewItem[] = params.candidates.map((candidate) => {
    const record = recordByExternalId.get(candidate.externalId)

    if (record) {
      const credential = credentialById.get(record.credentialId)
      const changedFields = credential ? diffMachineFields(candidate, credential, record) : []
      return {
        externalId: candidate.externalId,
        disposition: changedFields.length > 0 ? ('update' as const) : ('unchanged' as const),
        existingCredentialId: record.credentialId,
        changedFields,
      }
    }

    const keyTypeId = keyTypeIdByName.get(candidate.keyTypeName)
    const isCandidateForMatch = (c: { id: string; keyTypeId: string }) =>
      !syncedCredentialIds.has(c.id) && c.keyTypeId === keyTypeId
    const duplicate =
      candidate.identifierHint === null
        ? nameMatches.find((c) => isCandidateForMatch(c) && c.name === toCredentialName(candidate.displayName))
        : hintMatches.find((c) => isCandidateForMatch(c) && c.identifierHint === candidate.identifierHint)
    if (duplicate) {
      return {
        externalId: candidate.externalId,
        disposition: 'possible_duplicate' as const,
        existingCredentialId: duplicate.id,
        changedFields: [],
      }
    }

    return {
      externalId: candidate.externalId,
      disposition: 'create' as const,
      existingCredentialId: null,
      changedFields: [],
    }
  })

  const candidateExternalIds = new Set(params.candidates.map((c) => c.externalId))
  // 記録済みの消失は出さない（出し続けると、新しい消失に気づけない）
  const disappeared = (params.partial ? [] : records)
    .filter((r) => !candidateExternalIds.has(r.externalId) && r.disappearedAt === null)
    .map((r) => ({
      externalId: r.externalId,
      credentialId: r.credentialId,
      displayName: r.displayName,
    }))

  return { items, disappeared }
}

/**
 * ユーザーが承認した同期候補を書き込む（1トランザクション）。
 * - sync record がない候補: credential + sync record を新規作成
 * - sync record がある候補: 機械管理フィールド（identifier_hint / config_url / permissions /
 *   last_used_at）のみ更新。
 *   人が編集した purpose / owner / sensitivity_level は上書きしない
 * - 承認の有無に関わらず、候補にある既知レコード: まだ存在する事実（last_seen_at）を記録し、消失を取り消す
 * - 今回の全件スキャンに含まれない既知レコード: disappeared_at を記録するのみ
 *   （自動 revoke はしない。人のレビューに委ねる）。読み取れない行があったスキャンでは判定しない
 */
export async function applyCredentialSync(
  params: ApplyCredentialSyncParams,
): Promise<SyncApplyResult> {
  assertBatchSize(params.candidates)
  assertHintsSafe(params.candidates)

  const service = await resolveActiveService(params.organizationId, params.servicePresetName)
  const approvedSet = new Set(params.approvedExternalIds)
  const approvedCandidates = params.candidates.filter((c) => approvedSet.has(c.externalId))
  const keyTypeIdByName = resolveKeyTypeIds(service, approvedCandidates)
  const records = await loadSyncRecords(params.organizationId, service.id, params.source)
  assertDetailPageTarget(params, records)
  const recordByExternalId = new Map(records.map((r) => [r.externalId, r]))

  const linkedCredentialIds = records.map((r) => r.credentialId)
  const linkedCredentials = linkedCredentialIds.length
    ? await db.query.identityCredentials.findMany({
        where: and(
          eq(identityCredentials.organizationId, params.organizationId),
          inArray(identityCredentials.id, linkedCredentialIds),
        ),
      })
    : []
  const credentialById = new Map(linkedCredentials.map((c) => [c.id, c]))

  const ownRecord = (record: SyncRecordRow) =>
    and(eq(credentialSyncRecords.id, record.id), eq(credentialSyncRecords.organizationId, params.organizationId))
  const now = new Date()
  const result: SyncApplyResult = { created: 0, updated: 0, unchanged: 0, disappeared: 0 }

  try {
    await db.transaction(async (tx) => {
      for (const candidate of params.candidates) {
        const approved = approvedSet.has(candidate.externalId)
        const record = recordByExternalId.get(candidate.externalId)

        if (!record) {
          if (!approved) continue
          const credentialId = createId()
          await tx.insert(identityCredentials).values({
            id: credentialId,
            organizationId: params.organizationId,
            serviceId: service.id,
            keyTypeId: keyTypeIdByName.get(candidate.keyTypeName)!,
            // 一覧で見分けるための名前。作成時のみ自動生成し、以後の同期では上書きしない
            name: toCredentialName(candidate.displayName),
            // purpose の初期値として SaaS 側の表示名を入れる（以後は人が編集）
            purpose: candidate.displayName,
            identifierHint: candidate.identifierHint,
            configUrl: candidate.configUrl,
            permissions: candidate.capabilities?.length ? toPermissions(candidate.capabilities) : null,
            lastUsedAt: toLastUsedAt(candidate.lastUsedOn),
            enrichedBy: params.actor.actorId,
            enrichedAt: now,
            enrichmentSource: 'extension',
          })

          await tx.insert(credentialSyncRecords).values({
            id: createId(),
            organizationId: params.organizationId,
            serviceId: service.id,
            credentialId,
            source: params.source,
            externalId: candidate.externalId,
            displayName: candidate.displayName,
            adapterVersion: params.adapterVersion,
            lastSeenAt: now,
          })

          await createAuditLog({
            organizationId: params.organizationId,
            actor: params.actor,
            action: AUDIT_ACTIONS.EXTENSION_SYNC_CREATE,
            resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
            resourceId: credentialId,
            after: {
              source: params.source,
              externalId: candidate.externalId,
              displayName: candidate.displayName,
              keyTypeName: candidate.keyTypeName,
              adminUserIds: [params.actor.actorId],
            },
          }, tx)

          // ほかの作成経路と同じく、登録した人を管理者にする（docs/specs/spec-web.md「作成時の管理者指定」）
          await insertCredentialAdminsInTx(tx, {
            organizationId: params.organizationId,
            credentialId,
            adminUserIds: [params.actor.actorId],
            actor: params.actor,
          })

          result.created += 1
          continue
        }

        const credential = credentialById.get(record.credentialId)
        const changedFields = credential ? diffMachineFields(candidate, credential, record) : []

        if (changedFields.length === 0 || !approved) {
          // 変更なし・未承認でも「まだ SaaS 側に存在する」事実は記録する
          await tx
            .update(credentialSyncRecords)
            .set({ lastSeenAt: now, disappearedAt: null, adapterVersion: params.adapterVersion, updatedAt: now })
            .where(ownRecord(record))
          if (changedFields.length === 0) result.unchanged += 1
          continue
        }

        if (changedFields.some((field) => field !== 'displayName' && field !== 'reappeared')) {
          const updates: Partial<typeof identityCredentials.$inferInsert> = { updatedAt: now }
          if (changedFields.includes('identifierHint')) updates.identifierHint = candidate.identifierHint
          if (changedFields.includes('configUrl')) updates.configUrl = candidate.configUrl
          if (changedFields.includes('permissions')) updates.permissions = toPermissions(candidate.capabilities!)
          if (changedFields.includes('lastUsedAt')) updates.lastUsedAt = toLastUsedAt(candidate.lastUsedOn)
          await tx
            .update(identityCredentials)
            .set(updates)
            .where(
              and(
                eq(identityCredentials.id, record.credentialId),
                eq(identityCredentials.organizationId, params.organizationId),
              ),
            )
        }

        await tx
          .update(credentialSyncRecords)
          .set({
            displayName: candidate.displayName,
            adapterVersion: params.adapterVersion,
            lastSeenAt: now,
            disappearedAt: null,
            updatedAt: now,
          })
          .where(ownRecord(record))

        await createAuditLog({
          organizationId: params.organizationId,
          actor: params.actor,
          action: AUDIT_ACTIONS.EXTENSION_SYNC_UPDATE,
          resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
          resourceId: record.credentialId,
          before: credential
            ? {
                identifierHint: credential.identifierHint,
                configUrl: credential.configUrl,
                displayName: record.displayName,
                ...(changedFields.includes('permissions') ? { permissions: credential.permissions } : {}),
              }
            : null,
          after: {
            identifierHint: candidate.identifierHint,
            configUrl: credential && !changedFields.includes('configUrl') ? credential.configUrl : candidate.configUrl,
            displayName: candidate.displayName,
            ...(changedFields.includes('permissions') ? { permissions: toPermissions(candidate.capabilities!) } : {}),
            changedFields,
          },
        }, tx)

        result.updated += 1
      }

      // 全件スキャンに含まれない既知レコード → disappeared_at を記録
      // （candidates はページ全体の抽出結果なので、承認有無に関わらず存在確認として使える）
      const candidateExternalIds = new Set(params.candidates.map((c) => c.externalId))
      for (const record of params.partial ? [] : records) {
        if (candidateExternalIds.has(record.externalId)) continue
        if (record.disappearedAt !== null) continue

        await tx
          .update(credentialSyncRecords)
          .set({ disappearedAt: now, updatedAt: now })
          .where(ownRecord(record))

        await createAuditLog({
          organizationId: params.organizationId,
          actor: params.actor,
          action: AUDIT_ACTIONS.EXTENSION_SYNC_DISAPPEARED,
          resourceType: RESOURCE_TYPES.CREDENTIAL_SYNC_RECORD,
          resourceId: record.id,
          after: {
            source: params.source,
            externalId: record.externalId,
            credentialId: record.credentialId,
          },
        }, tx)

        result.disappeared += 1
      }
    })
  } catch (err) {
    // 並行する同期が同じ externalId を先に作成した場合、ユニークインデックス違反を
    // DUPLICATE として扱う（生の 23505 を 500 にしない）
    if (isUniqueViolation(err)) {
      throw new ExtensionSyncError('同じ externalId の同期レコードが既に存在します', 'DUPLICATE')
    }
    throw err
  }

  return result
}
