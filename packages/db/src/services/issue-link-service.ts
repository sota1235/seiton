import { createId } from '@paralleldrive/cuid2'
import { and, eq, inArray, isNull, ne } from 'drizzle-orm'
import { ISSUE_INTEGRATION_TYPE } from '@seiton/shared'
import { db } from '../index'
import type { Actor, HumanActor } from '../actor'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { identityCredentials } from '../schema/identity-credentials'
import { identityLocations } from '../schema/identity-locations'
import { integrations } from '../schema/integrations'
import { issueLinks } from '../schema/issue-links'
import { isUniqueViolation } from './db-errors'
import { getAllLeakedCredentialTasks, getLeakedCredentialTasks, type UnregisteredLeakTask, type UnverifiableLeakTask } from './leak-task-service'
import type { TaskItem } from './task-service'
import {
  getArchivedButPresentTasks,
  getDeadKeyDeployedTasks,
  getExpiredTasks,
  getExpiringSoonTasks,
  getIntegrationDisconnectedTasks,
  getIssuerDeadTasks,
  getIssuerMissingTasks,
  getLinksAllDeadTasks,
  getRevokePendingTasks,
  getRotationDueTasks,
  getUnlinkedTasks,
} from './task-service'

/**
 * 要対応の対象と外部の Issue の紐付け（docs/specs/spec-issue-tracker.md）。
 * 外部の API は呼ばない。呼び出し元が「行を入れる → Issue を作る → 結果を保存する」の順で使う
 */

export class IssueLinkError extends Error {
  constructor(
    message: string,
    public readonly code: 'NOT_FOUND' | 'NOT_CONNECTED' | 'ALREADY_LINKED' | 'INVALID_LABELS',
  ) {
    super(message)
    this.name = 'IssueLinkError'
  }
}

export type IssueSubject = { type: 'credential' | 'location'; id: string }

type Tx = Parameters<Parameters<(typeof db)['transaction']>[0]>[0]
type IssueLinkRow = typeof issueLinks.$inferSelect

/**
 * Issue を作れるタスク。note_unattached は台帳の整理であり、鍵への対応ではないため除く。
 * 台帳にない漏洩したキーは、Issue を紐付ける Credential がないため除く
 */
export type IssueTask = Exclude<
  TaskItem,
  { taskType: 'note_unattached' } | UnregisteredLeakTask | UnverifiableLeakTask
>

/** タスクがどの Credential / Location のものか */
export function issueTaskSubject(task: IssueTask): IssueSubject {
  if ('entity' in task) return { type: task.entity, id: task.entityId }
  if ('locationId' in task) return { type: 'location', id: task.locationId }
  return { type: 'credential', id: task.credentialId }
}

const ISSUE_TASK_LOADERS = {
  unlinked: getUnlinkedTasks,
  expired: getExpiredTasks,
  expiring_soon: getExpiringSoonTasks,
  rotation_due: getRotationDueTasks,
  revoke_pending: getRevokePendingTasks,
  issuer_dead: getIssuerDeadTasks,
  issuer_missing: getIssuerMissingTasks,
  links_all_dead: getLinksAllDeadTasks,
  dead_key_deployed: getDeadKeyDeployedTasks,
  integration_disconnected: getIntegrationDisconnectedTasks,
  archived_but_present: getArchivedButPresentTasks,
  leaked: getLeakedCredentialTasks,
} satisfies Record<IssueTask['taskType'], (organizationId: string) => Promise<IssueTask[]>>

async function getIssueTasks(organizationId: string): Promise<IssueTask[]> {
  const loaders: ((organizationId: string) => Promise<IssueTask[]>)[] = Object.values(ISSUE_TASK_LOADERS)
  return (await Promise.all(loaders.map((load) => load(organizationId)))).flat()
}

const subjectKey = ({ type, id }: IssueSubject) => `${type}:${id}`

/**
 * 解消していない対象。対応不要にした漏洩も含める。
 * タスクから外しただけでキーは使えるままなので、Issue を「解消した」として閉じない
 */
async function getUnresolvedSubjectKeys(organizationId: string): Promise<Set<string>> {
  const [tasks, leaks] = await Promise.all([getIssueTasks(organizationId), getAllLeakedCredentialTasks(organizationId)])
  return new Set([...tasks, ...leaks].map((task) => subjectKey(issueTaskSubject(task))))
}

/** 対象に今あるタスク。Task 画面と同じ判定を使い、条件を二重に持たない */
export async function getIssueTasksForSubject(organizationId: string, subject: IssueSubject): Promise<IssueTask[]> {
  const tasks = await getIssueTasks(organizationId)
  return tasks.filter((task) => subjectKey(issueTaskSubject(task)) === subjectKey(subject))
}

/**
 * 対応が必要なタスクがなくなった（解消した）紐付けの ID。
 *
 * タスクは種別ごとに別のクエリで求めるため、その間に種別が変わる（期限が近い → 期限切れ）と、
 * どちらにも出ないことがある。Issue を誤って閉じないよう、2 回続けて出なかったものだけを返す。
 * 紐付けを読んだ後に呼ぶこと。逆にすると、後から出たタスクの Issue を解消とみなしてしまう
 */
export async function findResolvedIssueLinkIds(
  organizationId: string,
  links: Pick<IssueLinkRow, 'id' | 'credentialId' | 'locationId'>[],
): Promise<Set<string>> {
  let resolved = links.filter((link) => linkSubject(link) !== null)
  for (let attempt = 0; attempt < 2 && resolved.length > 0; attempt++) {
    const active = await getUnresolvedSubjectKeys(organizationId)
    resolved = resolved.filter((link) => !active.has(subjectKey(linkSubject(link)!)))
  }
  return new Set(resolved.map((link) => link.id))
}

/** 接続中の Issue 用のインテグレーション。1 組織に 1 つ（DB の部分一意インデックスで保証） */
export async function findIssueIntegration(organizationId: string) {
  return db.query.integrations.findFirst({
    where: and(
      eq(integrations.organizationId, organizationId),
      eq(integrations.type, ISSUE_INTEGRATION_TYPE),
      ne(integrations.status, 'disconnected'),
    ),
  })
}

export type IssueLinkSummary = {
  id: string
  subjectType: IssueSubject['type']
  subjectId: string
  number: string
  url: string
  /** 最後に取得した Issue の状態。unavailable は、削除されたか読めなくなっている */
  status: 'open' | 'closed' | 'unavailable'
  /** 担当者の GitHub のユーザー名 */
  assignee: string | null
}

/** 作成済みで同期中の紐付け。`creating` は成否が確かめられていないため含めない */
export async function listOpenIssueLinks(organizationId: string): Promise<IssueLinkSummary[]> {
  const rows = await db
    .select()
    .from(issueLinks)
    .where(and(
      eq(issueLinks.organizationId, organizationId),
      isNull(issueLinks.endedAt),
      ne(issueLinks.status, 'creating'),
    ))
  return rows.flatMap((row) => {
    const summary = toIssueLinkSummary(row)
    return summary ? [summary] : []
  })
}

export function toIssueLinkSummary(row: IssueLinkRow): IssueLinkSummary | null {
  const subject = linkSubject(row)
  if (!subject || !row.externalId || !row.externalUrl) return null
  return {
    id: row.id,
    subjectType: subject.type,
    subjectId: subject.id,
    number: row.externalId,
    url: row.externalUrl,
    status: row.status as IssueLinkSummary['status'],
    assignee: row.externalAssignee,
  }
}

function linkSubject(row: Pick<IssueLinkRow, 'credentialId' | 'locationId'>): IssueSubject | null {
  if (row.credentialId) return { type: 'credential', id: row.credentialId }
  if (row.locationId) return { type: 'location', id: row.locationId }
  return null
}

/** 対象の、同期中の紐付け。`creating` も返す */
export async function findActiveIssueLink(
  organizationId: string,
  subject: IssueSubject,
): Promise<IssueLinkRow | undefined> {
  return db.query.issueLinks.findFirst({
    where: and(
      eq(issueLinks.organizationId, organizationId),
      subject.type === 'credential' ? eq(issueLinks.credentialId, subject.id) : eq(issueLinks.locationId, subject.id),
      isNull(issueLinks.endedAt),
    ),
  })
}

async function assertSubjectOwned(tx: Tx, organizationId: string, subject: IssueSubject): Promise<void> {
  const [row] = subject.type === 'credential'
    ? await tx
        .select({ id: identityCredentials.id })
        .from(identityCredentials)
        .where(and(eq(identityCredentials.id, subject.id), eq(identityCredentials.organizationId, organizationId)))
    : await tx
        .select({ id: identityLocations.id })
        .from(identityLocations)
        .where(and(eq(identityLocations.id, subject.id), eq(identityLocations.organizationId, organizationId)))
  if (!row) throw new IssueLinkError('対象が見つかりません', 'NOT_FOUND')
}

/**
 * Issue を作る前に `creating` の行を入れる。
 * 先に行を取ることで、同時に押されても GitHub に 2 件作られない
 */
export async function beginIssueLink(params: {
  organizationId: string
  integrationId: string
  subject: IssueSubject
  /** 作成先のリポジトリ（owner/repo） */
  container: string
  actor: HumanActor
}): Promise<{ id: string }> {
  const { organizationId, integrationId, subject, container, actor } = params
  try {
    return await db.transaction(async (tx) => {
      // 切断と同時に走っても、切断済みの接続に紐付けが残らないよう接続の行をロックする
      const [integration] = await tx
        .select({ id: integrations.id })
        .from(integrations)
        .where(and(
          eq(integrations.id, integrationId),
          eq(integrations.organizationId, organizationId),
          eq(integrations.type, ISSUE_INTEGRATION_TYPE),
          ne(integrations.status, 'disconnected'),
        ))
        .for('update')
      if (!integration) throw new IssueLinkError('GitHub Issues が接続されていません', 'NOT_CONNECTED')
      await assertSubjectOwned(tx, organizationId, subject)

      const id = createId()
      await tx.insert(issueLinks).values({
        id,
        organizationId,
        integrationId,
        subjectType: subject.type,
        credentialId: subject.type === 'credential' ? subject.id : null,
        locationId: subject.type === 'location' ? subject.id : null,
        status: 'creating',
        externalContainer: container,
        createdBy: actor.actorId,
      })
      return { id }
    })
  } catch (err) {
    if (isUniqueViolation(err)) throw new IssueLinkError('この対象の Issue はすでにあります', 'ALREADY_LINKED')
    throw err
  }
}

type IssueLinkEndReason = 'resolved' | 'subject_deleted' | 'disconnected' | 'unlinked'

/** 対象の履歴に出すため、監査ログは Credential / Location に対する操作として残す */
async function auditLink(
  tx: Tx,
  link: IssueLinkRow,
  actor: Actor,
  action: typeof AUDIT_ACTIONS.ISSUE_LINK_CREATE | typeof AUDIT_ACTIONS.ISSUE_LINK_END,
  end?: { reason: IssueLinkEndReason; isIssueClosed?: boolean },
): Promise<void> {
  const subject = linkSubject(link)
  if (!subject) return
  const issue = link.externalId ? `${link.externalContainer}#${link.externalId}` : null
  await createAuditLog(
    {
      organizationId: link.organizationId,
      actor,
      action,
      resourceType: subject.type === 'credential' ? RESOURCE_TYPES.IDENTITY_CREDENTIAL : RESOURCE_TYPES.IDENTITY_LOCATION,
      resourceId: subject.id,
      ...(end ? { before: { issue, endReason: end.reason, isIssueClosed: end.isIssueClosed ?? false } } : { after: { issue } }),
    },
    tx,
  )
}

/**
 * GitHub で作れた（または照合で見つかった）Issue を保存する。
 * 作成中に切断や解除で終わっていても、どの Issue だったかは残す
 */
export async function completeIssueLink(params: {
  organizationId: string
  linkId: string
  issue: { number: number; nodeId: string; url: string; updatedAt: Date }
  actor: Actor
}): Promise<IssueLinkRow | null> {
  const { organizationId, linkId, issue, actor } = params
  return db.transaction(async (tx) => {
    const [updated] = await tx
      .update(issueLinks)
      .set({
        status: 'open',
        externalId: String(issue.number),
        externalNodeId: issue.nodeId,
        externalUrl: issue.url,
        externalUpdatedAt: issue.updatedAt,
        updatedAt: new Date(),
      })
      .where(and(
        eq(issueLinks.id, linkId),
        eq(issueLinks.organizationId, organizationId),
        eq(issueLinks.status, 'creating'),
      ))
      .returning()
    if (!updated) return null
    await auditLink(tx, updated, actor, AUDIT_ACTIONS.ISSUE_LINK_CREATE)
    return updated
  })
}

/** Issue が作られなかったと分かった `creating` の行を消し、作り直せるようにする */
export async function discardCreatingIssueLink(organizationId: string, linkId: string): Promise<void> {
  await db
    .delete(issueLinks)
    .where(and(
      eq(issueLinks.id, linkId),
      eq(issueLinks.organizationId, organizationId),
      eq(issueLinks.status, 'creating'),
    ))
}

/** 人が紐付けを外す。GitHub の Issue には触らない */
export async function unlinkIssue(params: {
  organizationId: string
  linkId: string
  actor: HumanActor
}): Promise<void> {
  const { organizationId, linkId, actor } = params
  await db.transaction(async (tx) => {
    const [link] = await tx
      .update(issueLinks)
      .set({ endedAt: new Date(), endReason: 'unlinked', updatedAt: new Date() })
      .where(and(
        eq(issueLinks.id, linkId),
        eq(issueLinks.organizationId, organizationId),
        isNull(issueLinks.endedAt),
      ))
      .returning()
    if (!link) throw new IssueLinkError('紐付けが見つかりません', 'NOT_FOUND')
    await auditLink(tx, link, actor, AUDIT_ACTIONS.ISSUE_LINK_END, { reason: 'unlinked' })
  })
}

/**
 * 切断した接続の、同期中の紐付けをすべて終える。
 * beginIssueLink が接続の行をロックするため、必ず接続の行を更新した後に呼ぶこと
 * （先に呼ぶと、その間に作られた紐付けが残る）
 */
export async function endIssueLinksForIntegrationInTx(
  tx: Tx,
  params: { organizationId: string; integrationId: string; actor: Actor },
): Promise<void> {
  const ended = await tx
    .update(issueLinks)
    .set({ endedAt: new Date(), endReason: 'disconnected', updatedAt: new Date() })
    .where(and(
      eq(issueLinks.organizationId, params.organizationId),
      eq(issueLinks.integrationId, params.integrationId),
      isNull(issueLinks.endedAt),
    ))
    .returning()
  for (const link of ended) {
    await auditLink(tx, link, params.actor, AUDIT_ACTIONS.ISSUE_LINK_END, { reason: 'disconnected' })
  }
}

// ここから下は、scanner の同期（spec-issue-tracker.md §7）が使う

export type IssueLink = IssueLinkRow

/** 接続中の Issue 用の接続。全組織をまたぐ。紐付けがなくても、接続の問題に気づけるよう含める */
export async function listIssueSyncTargets(): Promise<{ integrationId: string; organizationId: string }[]> {
  return db
    .select({ integrationId: integrations.id, organizationId: integrations.organizationId })
    .from(integrations)
    .where(and(eq(integrations.type, ISSUE_INTEGRATION_TYPE), ne(integrations.status, 'disconnected')))
}

type SyncTarget = { organizationId: string; integrationId: string }

/** 接続の、同期中の紐付け。`creating` も返す */
export async function listActiveIssueLinks(target: SyncTarget): Promise<IssueLinkRow[]> {
  return db
    .select()
    .from(issueLinks)
    .where(and(
      eq(issueLinks.organizationId, target.organizationId),
      eq(issueLinks.integrationId, target.integrationId),
      isNull(issueLinks.endedAt),
    ))
}

/**
 * 取得した Issue の状態を保存する。
 *
 * 次の同期は last_synced_at の最大値を起点に、更新された Issue だけを取得する。
 * 一部だけ保存すると残りの更新を取りこぼすため、1 回の取得の結果は必ずまとめて渡すこと
 */
export async function saveIssueStates(params: {
  organizationId: string
  states: { linkId: string; isOpen: boolean; assignee: string | null; updatedAt: Date }[]
  /** 取得を始めた時刻 */
  syncedAt: Date
}): Promise<void> {
  const { organizationId, states, syncedAt } = params
  if (states.length === 0) return
  await db.transaction(async (tx) => {
    for (const state of states) {
      await tx
        .update(issueLinks)
        .set({
          status: state.isOpen ? 'open' : 'closed',
          externalAssignee: state.assignee,
          externalUpdatedAt: state.updatedAt,
          lastSyncedAt: syncedAt,
          lastError: null,
          updatedAt: new Date(),
        })
        .where(and(
          eq(issueLinks.id, state.linkId),
          eq(issueLinks.organizationId, organizationId),
          isNull(issueLinks.endedAt),
        ))
    }
  })
}

/** 見つからなくなった Issue。最後に取得できた日時は変えない */
export async function markIssuesUnavailable(organizationId: string, linkIds: string[]): Promise<void> {
  if (linkIds.length === 0) return
  await db
    .update(issueLinks)
    .set({ status: 'unavailable', externalAssignee: null, updatedAt: new Date() })
    .where(and(
      inArray(issueLinks.id, linkIds),
      eq(issueLinks.organizationId, organizationId),
      isNull(issueLinks.endedAt),
      ne(issueLinks.status, 'creating'),
    ))
}

export async function recordIssueLinkError(organizationId: string, linkId: string, message: string): Promise<void> {
  await db
    .update(issueLinks)
    .set({ lastError: message.slice(0, 2000), updatedAt: new Date() })
    .where(and(eq(issueLinks.id, linkId), eq(issueLinks.organizationId, organizationId)))
}

/** 同期中の紐付けを読み直す。GitHub に書き込む直前に、人が外したり対象が削除されたりしていないかを確かめる */
export async function findActiveIssueLinkById(organizationId: string, linkId: string): Promise<IssueLinkRow | undefined> {
  return db.query.issueLinks.findFirst({
    where: and(
      eq(issueLinks.id, linkId),
      eq(issueLinks.organizationId, organizationId),
      isNull(issueLinks.endedAt),
    ),
  })
}

/** 同期を終える。すでに終わっていたら何もせず false を返す */
export async function endIssueLink(params: {
  organizationId: string
  linkId: string
  reason: 'resolved' | 'subject_deleted'
  /** seiton が Issue を閉じたか。人が先に閉じていれば false */
  isIssueClosed: boolean
  actor: Actor
}): Promise<boolean> {
  const { organizationId, linkId, reason, isIssueClosed, actor } = params
  return db.transaction(async (tx) => {
    const [link] = await tx
      .update(issueLinks)
      .set({
        endedAt: new Date(),
        endReason: reason,
        ...(isIssueClosed ? { status: 'closed' } : {}),
        lastError: null,
        updatedAt: new Date(),
      })
      .where(and(
        eq(issueLinks.id, linkId),
        eq(issueLinks.organizationId, organizationId),
        isNull(issueLinks.endedAt),
      ))
      .returning()
    if (!link) return false
    await auditLink(tx, link, actor, AUDIT_ACTIONS.ISSUE_LINK_END, { reason, isIssueClosed })
    return true
  })
}

/** 同期の結果を接続の画面に出す。成功したら null を渡して消す */
export async function setIssueSyncError(target: SyncTarget, message: string | null): Promise<void> {
  await db
    .update(integrations)
    .set({ lastError: message?.slice(0, 2000) ?? null })
    .where(and(
      eq(integrations.id, target.integrationId),
      eq(integrations.organizationId, target.organizationId),
      eq(integrations.type, ISSUE_INTEGRATION_TYPE),
    ))
}
