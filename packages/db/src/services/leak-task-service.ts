import { createId } from '@paralleldrive/cuid2'
import { and, desc, eq, inArray, ne, sql } from 'drizzle-orm'
import {
  isIssuerDead,
  LEAK_KEY_KIND_INFO,
  type LeakDismissalReason,
  type LeakKeyKind,
} from '@seiton/shared'
import { db } from '../index'
import type { HumanActor } from '../actor'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { credentialKeyTypes } from '../schema/credential-key-types'
import { identityCredentials } from '../schema/identity-credentials'
import { integrations } from '../schema/integrations'
import { leakDismissals } from '../schema/leak-dismissals'
import { leakFindings } from '../schema/leak-findings'
import { services } from '../schema/services'
import { users } from '../schema/users'
import { myCredentialIdsSubquery } from './task-service'

/**
 * 漏洩したキーと台帳の突合（docs/specs/spec-leak-matching.md §4）。
 * Credential との対応も、対応が必要かどうかも保存せず、読むたびに求める
 */

export class LeakError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND',
  ) {
    super(message)
    this.name = 'LeakError'
  }
}

/**
 * - active: 台帳にあり、使える
 * - inactive: 台帳にあり、発行元で無効化されただけ（有効に戻せる）
 * - unregistered: 接続済みのサービスのキーだが、台帳にない
 * - not_connected: サービスを接続しておらず、照合できない
 * - resolved: 失効・削除などを確認でき、対応は要らない
 */
export type LeakState = 'active' | 'inactive' | 'unregistered' | 'not_connected' | 'resolved'

export type LeakMatch = {
  credentialId: string
  credentialName: string | null
  serviceName: string
  keyTypeName: string
  status: string
  issuerStatus: string | null
  issuerMissingSince: Date | null
  issuerExpiresAt: Date | null
  sourceIntegrationId: string | null
  sourceIntegrationStatus: string | null
}

/** 発行元と同期しているか。切断済みなら同期は止まっており、手動で登録したものと同じく人の判断に委ねる */
function isSynced(match: LeakMatch): boolean {
  return match.sourceIntegrationId !== null && match.sourceIntegrationStatus !== 'disconnected'
}

function matchState(match: LeakMatch, now: Date): 'active' | 'inactive' | 'resolved' {
  if (match.issuerMissingSince !== null) return 'resolved'
  // 無効化は発行元で元に戻せるため、解消としない
  if (isIssuerDead(match.issuerStatus) && match.issuerStatus !== 'inactive') return 'resolved'
  if (match.issuerExpiresAt !== null && match.issuerExpiresAt <= now) return 'resolved'
  if (!isSynced(match) && match.status === 'archived') return 'resolved'
  return match.issuerStatus === 'inactive' ? 'inactive' : 'active'
}

const MATCH_STATE_ORDER = { active: 0, inactive: 1, resolved: 2 } as const

/**
 * 同じ ID の Credential が複数あるとき（手動で登録した後にスキャンでも見つかった場合など）に、1 つを選ぶ。
 * 発行元の状態が分かるものを優先し、その中では対応が必要なものを選ぶ
 */
export function resolveLeakMatch(
  matches: LeakMatch[],
  now: Date,
): { match: LeakMatch; state: 'active' | 'inactive' | 'resolved'; isSynced: boolean } | null {
  const synced = matches.filter(isSynced)
  const [first] = (synced.length > 0 ? synced : matches)
    .map((match) => ({ match, state: matchState(match, now), isSynced: isSynced(match) }))
    .sort(
      (a, b) =>
        MATCH_STATE_ORDER[a.state] - MATCH_STATE_ORDER[b.state] ||
        Number(a.match.status === 'archived') - Number(b.match.status === 'archived') ||
        a.match.credentialId.localeCompare(b.match.credentialId),
    )
  return first ?? null
}

export type LeakDismissal = {
  reason: LeakDismissalReason
  note: string | null
  dismissedByName: string
  dismissedAt: Date
}

type LeakedKey = {
  /** このキーで最初に取り込んだ場所の ID。URL などでキーを指すのに使う */
  leakId: string
  kind: LeakKeyKind
  identifier: string
  placeCount: number
  /** 最後に見つかった場所のリポジトリと、その検出日時 */
  repository: string
  detectedAt: Date
  state: LeakState
  match: LeakMatch | null
  /** 同じ ID を持つすべての Credential */
  credentialIds: string[]
  isSynced: boolean
  dismissal: LeakDismissal | null
}

/** 漏洩したキーを、台帳・接続・対応不要の記録と突き合わせる。identifier を渡すと、そのキーだけを調べる */
async function loadLeakedKeys(organizationId: string, identifier?: string): Promise<LeakedKey[]> {
  const findingConditions = and(
    eq(leakFindings.organizationId, organizationId),
    identifier === undefined ? undefined : eq(leakFindings.identifier, identifier),
  )
  const [keys, matches, dismissals, connected] = await Promise.all([
    db
      .select({
        leakId: sql<string>`(array_agg(${leakFindings.id} ORDER BY ${leakFindings.firstDetectedAt}, ${leakFindings.id}))[1]`,
        kind: sql<LeakKeyKind>`min(${leakFindings.keyKind})`,
        identifier: leakFindings.identifier,
        placeCount: sql<number>`count(*)::int`,
        repository: sql<string>`(array_agg(${leakFindings.repository} ORDER BY ${leakFindings.firstDetectedAt} DESC, ${leakFindings.id}))[1]`,
        detectedAt: sql<Date>`max(${leakFindings.firstDetectedAt})`.mapWith(leakFindings.firstDetectedAt),
      })
      .from(leakFindings)
      .where(findingConditions)
      .groupBy(leakFindings.identifier),
    db
      .select({
        identifier: identityCredentials.identifierHint,
        credentialId: identityCredentials.id,
        credentialName: identityCredentials.name,
        serviceName: services.name,
        keyTypeName: credentialKeyTypes.name,
        status: identityCredentials.status,
        issuerStatus: identityCredentials.issuerStatus,
        issuerMissingSince: identityCredentials.issuerMissingSince,
        issuerExpiresAt: identityCredentials.issuerExpiresAt,
        sourceIntegrationId: identityCredentials.sourceIntegrationId,
        sourceIntegrationStatus: integrations.status,
      })
      .from(identityCredentials)
      .innerJoin(services, eq(identityCredentials.serviceId, services.id))
      .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))
      .leftJoin(integrations, eq(identityCredentials.sourceIntegrationId, integrations.id))
      .where(and(
        eq(identityCredentials.organizationId, organizationId),
        inArray(
          identityCredentials.identifierHint,
          db.select({ identifier: leakFindings.identifier }).from(leakFindings).where(findingConditions),
        ),
      )),
    db
      .select({
        identifier: leakDismissals.identifier,
        reason: leakDismissals.reason,
        note: leakDismissals.note,
        dismissedByName: users.name,
        dismissedAt: leakDismissals.dismissedAt,
        coveredUntil: leakDismissals.coveredUntil,
      })
      .from(leakDismissals)
      .innerJoin(users, eq(leakDismissals.dismissedBy, users.id))
      .where(and(
        eq(leakDismissals.organizationId, organizationId),
        identifier === undefined ? undefined : eq(leakDismissals.identifier, identifier),
      )),
    db
      .selectDistinct({ type: integrations.type })
      .from(integrations)
      .where(and(eq(integrations.organizationId, organizationId), ne(integrations.status, 'disconnected'))),
  ])

  const matchesByIdentifier = new Map<string, LeakMatch[]>()
  for (const { identifier: hint, ...match } of matches) {
    if (hint !== null) matchesByIdentifier.set(hint, [...(matchesByIdentifier.get(hint) ?? []), match])
  }
  const dismissalByIdentifier = new Map(dismissals.map(({ identifier: key, coveredUntil, ...dismissal }) => [key, { coveredUntil, dismissal }]))
  const connectedTypes = new Set(connected.map(({ type }) => type))
  const now = new Date()

  return keys.map((key) => {
    const resolved = resolveLeakMatch(matchesByIdentifier.get(key.identifier) ?? [], now)
    const record = dismissalByIdentifier.get(key.identifier)
    return {
      ...key,
      state:
        resolved?.state ??
        (connectedTypes.has(LEAK_KEY_KIND_INFO[key.kind].integrationType) ? 'unregistered' : 'not_connected'),
      match: resolved?.match ?? null,
      credentialIds: (matchesByIdentifier.get(key.identifier) ?? []).map((match) => match.credentialId),
      isSynced: resolved?.isSynced ?? false,
      // 対応不要にした後で新しい場所に見つかったら、もう一度確かめてもらう
      dismissal: record && key.detectedAt <= record.coveredUntil ? record.dismissal : null,
    }
  })
}

type LeakPlaceSummary = {
  identifierHint: string
  placeCount: number
  /** 最後に見つかった場所のリポジトリと、その検出日時 */
  repository: string
  detectedAt: Date
  /** 対応不要にしたもの */
  isDismissed: boolean
}

/** 台帳にあるキー */
export type LeakedCredentialTask = LeakPlaceSummary & {
  taskType: 'leaked'
  state: 'active' | 'inactive'
  credentialId: string
  /** 任意の表示名。未設定なら null */
  credentialName: string | null
  serviceName: string
  keyTypeName: string
  /** 発行元と同期しているか。していなければ、失効を seiton では確かめられない */
  isSynced: boolean
}

/** 台帳にないキー。サービスを接続していなければ、対応不要にしたものだけがこの形で出る */
export type UnregisteredLeakTask = LeakPlaceSummary & {
  taskType: 'leaked'
  state: 'unregistered'
  leakId: string
  serviceName: string
  keyTypeName: string
}

/** サービスを接続しておらず、台帳と照合できないキー。サービスごとに 1 件にまとめる */
export type UnverifiableLeakTask = {
  taskType: 'leaked'
  state: 'not_connected'
  serviceName: string
  keyCount: number
}

export type LeakedTask = LeakedCredentialTask | UnregisteredLeakTask | UnverifiableLeakTask

const TASK_STATE_ORDER = { active: 0, unregistered: 1, not_connected: 2, inactive: 3 } as const

function toLeakedTask(key: LeakedKey): LeakedCredentialTask | UnregisteredLeakTask {
  const summary = {
    taskType: 'leaked' as const,
    identifierHint: key.identifier,
    placeCount: key.placeCount,
    repository: key.repository,
    detectedAt: key.detectedAt,
    isDismissed: key.dismissal !== null,
  }
  if (key.match) {
    const { credentialId, credentialName, serviceName, keyTypeName } = key.match
    return {
      ...summary,
      state: key.state === 'inactive' ? 'inactive' : 'active',
      credentialId,
      credentialName,
      serviceName,
      keyTypeName,
      isSynced: key.isSynced,
    }
  }
  const { serviceName, keyTypeName } = LEAK_KEY_KIND_INFO[key.kind]
  return { ...summary, state: 'unregistered', leakId: key.leakId, serviceName, keyTypeName }
}

/**
 * 漏洩のタスクと、対応不要にしたもの。
 * userId を渡すと自分が管理する Credential だけにする。台帳にないキーは誰のものか分からないため含めない
 */
export async function getLeakedTasks(
  organizationId: string,
  userId?: string,
): Promise<{ open: LeakedTask[]; dismissed: LeakedTask[] }> {
  let keys = (await loadLeakedKeys(organizationId)).filter((key) => key.state !== 'resolved')
  if (userId) {
    const credentialIds = keys.flatMap((key) => key.credentialIds)
    const owned = credentialIds.length === 0 ? [] : await db
      .select({ credentialId: identityCredentials.id })
      .from(identityCredentials)
      .where(and(
        eq(identityCredentials.organizationId, organizationId),
        inArray(identityCredentials.id, credentialIds),
        inArray(identityCredentials.id, myCredentialIdsSubquery(userId)),
      ))
    const ownedIds = new Set(owned.map((row) => row.credentialId))
    // スキャンで作られたほうに管理者がいなくても、手動で登録したほうの管理者に気づいてもらう
    keys = keys.filter((key) => key.credentialIds.some((id) => ownedIds.has(id)))
  }
  keys.sort(
    (a, b) => b.detectedAt.getTime() - a.detectedAt.getTime() || a.identifier.localeCompare(b.identifier),
  )

  const dismissed = keys.filter((key) => key.dismissal).map(toLeakedTask)
  const open = keys.filter((key) => !key.dismissal)
  const unverifiable = new Map<string, number>()
  for (const key of open.filter(({ state }) => state === 'not_connected')) {
    const { serviceName } = LEAK_KEY_KIND_INFO[key.kind]
    unverifiable.set(serviceName, (unverifiable.get(serviceName) ?? 0) + 1)
  }
  const openTasks: LeakedTask[] = [
    ...open.filter(({ state }) => state !== 'not_connected').map(toLeakedTask),
    ...[...unverifiable].map(([serviceName, keyCount]) => ({
      taskType: 'leaked' as const,
      state: 'not_connected' as const,
      serviceName,
      keyCount,
    })),
  ]
  return { open: openTasks.sort((a, b) => TASK_STATE_ORDER[a.state] - TASK_STATE_ORDER[b.state]), dismissed }
}

/** 台帳にあるキーのタスク。Issue は Credential に紐付けるため、台帳にないキーは対象にできない */
export async function getLeakedCredentialTasks(organizationId: string): Promise<LeakedCredentialTask[]> {
  const { open } = await getLeakedTasks(organizationId)
  return open.filter((task): task is LeakedCredentialTask => 'credentialId' in task)
}

/** 台帳にあるキーのタスク。対応不要にしたものも含む */
export async function getAllLeakedCredentialTasks(organizationId: string): Promise<LeakedCredentialTask[]> {
  const { open, dismissed } = await getLeakedTasks(organizationId)
  return [...open, ...dismissed].filter((task): task is LeakedCredentialTask => 'credentialId' in task)
}

export type LeakPlace = {
  id: string
  repository: string
  repositoryHost: string | null
  path: string
  line: number
  commitSha: string
  firstDetectedAt: Date
}

export type LeakDetail = {
  id: string
  identifier: string
  state: LeakState
  serviceName: string
  keyTypeName: string
  /** 台帳の Credential。台帳になければ null */
  credentialId: string | null
  /** 発行元と同期しているか。していなければ、失効を seiton では確かめられない */
  isSynced: boolean
  dismissal: LeakDismissal | null
  /** 新しく見つかった順 */
  places: LeakPlace[]
}

/** 1 つのキーの漏洩箇所。identifier のキーが漏洩していなければ null */
export async function getLeakByIdentifier(organizationId: string, identifier: string): Promise<LeakDetail | null> {
  const [keys, places] = await Promise.all([
    loadLeakedKeys(organizationId, identifier),
    db
      .select({
        id: leakFindings.id,
        repository: leakFindings.repository,
        repositoryHost: sql<string | null>`NULLIF(${leakFindings.repositoryHost}, '')`,
        path: leakFindings.path,
        line: leakFindings.line,
        commitSha: leakFindings.commitSha,
        firstDetectedAt: leakFindings.firstDetectedAt,
      })
      .from(leakFindings)
      .where(and(eq(leakFindings.organizationId, organizationId), eq(leakFindings.identifier, identifier)))
      .orderBy(desc(leakFindings.firstDetectedAt), leakFindings.repository, leakFindings.path),
  ])
  const [key] = keys
  if (!key) return null
  const { serviceName, keyTypeName } = LEAK_KEY_KIND_INFO[key.kind]
  return {
    id: key.leakId,
    identifier,
    state: key.state,
    serviceName,
    keyTypeName,
    credentialId: key.match?.credentialId ?? null,
    isSynced: key.isSynced,
    dismissal: key.dismissal,
    places,
  }
}

export async function getLeak(organizationId: string, leakId: string): Promise<LeakDetail | null> {
  const finding = await db.query.leakFindings.findFirst({
    where: and(eq(leakFindings.id, leakId), eq(leakFindings.organizationId, organizationId)),
    columns: { identifier: true },
  })
  return finding ? getLeakByIdentifier(organizationId, finding.identifier) : null
}

/** 台帳にないキーを登録するときの、サービスとキータイプの初期値。組織で使っていなければ null */
export async function findLeakKeyType(
  organizationId: string,
  { serviceName, keyTypeName }: Pick<LeakDetail, 'serviceName' | 'keyTypeName'>,
): Promise<{ serviceId: string; keyTypeId: string } | null> {
  const [row] = await db
    .select({ serviceId: services.id, keyTypeId: credentialKeyTypes.id })
    .from(services)
    .innerJoin(credentialKeyTypes, eq(credentialKeyTypes.serviceId, services.id))
    .where(and(
      eq(services.organizationId, organizationId),
      eq(services.isActive, true),
      eq(services.name, serviceName),
      eq(credentialKeyTypes.name, keyTypeName),
    ))
  return row ?? null
}

/** 監査ログの対象。台帳にあれば Credential の履歴に出す */
function auditResource(leak: LeakDetail) {
  return leak.credentialId
    ? { resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL, resourceId: leak.credentialId }
    : { resourceType: RESOURCE_TYPES.LEAK, resourceId: leak.id }
}

async function requireLeak(organizationId: string, leakId: string): Promise<LeakDetail> {
  const leak = await getLeak(organizationId, leakId)
  if (!leak) throw new LeakError('漏洩したキーが見つかりません', 'NOT_FOUND')
  return leak
}

/** キーを対応不要にする。すでに対応不要なら、理由とメモを置き換える */
export async function dismissLeak(params: {
  organizationId: string
  leakId: string
  reason: LeakDismissalReason
  note: string | null
  /** 見ていた場所のうち、最後に見つかったものの検出日時。これより後に見つかった場所は対象にしない */
  coveredUntil: Date
  actor: HumanActor
}): Promise<void> {
  const { organizationId, leakId, reason, note, coveredUntil, actor } = params
  const leak = await requireLeak(organizationId, leakId)
  const now = new Date()
  const values = {
    reason,
    note,
    dismissedBy: actor.actorId,
    dismissedAt: now,
    // 未来の日時を渡されて、まだ見つかっていない場所まで対象になるのを防ぐ
    coveredUntil: coveredUntil < now ? coveredUntil : now,
  }
  await db.transaction(async (tx) => {
    await tx
      .insert(leakDismissals)
      .values({ id: createId(), organizationId, identifier: leak.identifier, ...values })
      .onConflictDoUpdate({ target: [leakDismissals.organizationId, leakDismissals.identifier], set: values })
    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.LEAK_DISMISS,
        ...auditResource(leak),
        after: { dismissalReason: reason, dismissalNote: note },
      },
      tx,
    )
  })
}

/** 対応不要を取り消し、タスクに戻す */
export async function cancelLeakDismissal(params: {
  organizationId: string
  leakId: string
  actor: HumanActor
}): Promise<void> {
  const { organizationId, leakId, actor } = params
  const leak = await requireLeak(organizationId, leakId)
  await db.transaction(async (tx) => {
    const [removed] = await tx
      .delete(leakDismissals)
      .where(and(eq(leakDismissals.organizationId, organizationId), eq(leakDismissals.identifier, leak.identifier)))
      .returning()
    // 同時に取り消されていても結果は同じなので、失敗にしない
    if (!removed) return
    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.LEAK_DISMISS_CANCEL,
        ...auditResource(leak),
        before: { dismissalReason: removed.reason, dismissalNote: removed.note },
      },
      tx,
    )
  })
}
