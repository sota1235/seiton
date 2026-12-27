import { createId } from '@paralleldrive/cuid2'
import { and, eq, isNull, ne } from 'drizzle-orm'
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
    public readonly code: 'NOT_FOUND' | 'NOT_CONNECTED' | 'ALREADY_LINKED',
  ) {
    super(message)
    this.name = 'IssueLinkError'
  }
}

export type IssueSubject = { type: 'credential' | 'location'; id: string }

type Tx = Parameters<Parameters<(typeof db)['transaction']>[0]>[0]
type IssueLinkRow = typeof issueLinks.$inferSelect

/** Issue を作れるタスクの種別。note_unattached は台帳の整理であり、鍵への対応ではないため除く */
export type IssueTask = Exclude<TaskItem, { taskType: 'note_unattached' }>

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
} satisfies Record<IssueTask['taskType'], (organizationId: string) => Promise<IssueTask[]>>

/** 対象に今あるタスク。Task 画面と同じ判定を使い、条件を二重に持たない */
export async function getIssueTasksForSubject(organizationId: string, subject: IssueSubject): Promise<IssueTask[]> {
  const loaders: ((organizationId: string) => Promise<IssueTask[]>)[] = Object.values(ISSUE_TASK_LOADERS)
  const tasks = (await Promise.all(loaders.map((load) => load(organizationId)))).flat()
  return tasks.filter((task) => {
    const { type, id } = issueTaskSubject(task)
    return type === subject.type && id === subject.id
  })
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
  return { id: row.id, subjectType: subject.type, subjectId: subject.id, number: row.externalId, url: row.externalUrl }
}

function linkSubject(row: IssueLinkRow): IssueSubject | null {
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

/** 対象の履歴に出すため、監査ログは Credential / Location に対する操作として残す */
async function auditLink(
  tx: Tx,
  link: IssueLinkRow,
  actor: Actor,
  action: typeof AUDIT_ACTIONS.ISSUE_LINK_CREATE | typeof AUDIT_ACTIONS.ISSUE_LINK_END,
  endReason?: 'disconnected' | 'unlinked',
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
      ...(action === AUDIT_ACTIONS.ISSUE_LINK_CREATE ? { after: { issue } } : { before: { issue, endReason } }),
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
  actor: HumanActor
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
    await auditLink(tx, link, actor, AUDIT_ACTIONS.ISSUE_LINK_END, 'unlinked')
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
    await auditLink(tx, link, params.actor, AUDIT_ACTIONS.ISSUE_LINK_END, 'disconnected')
  }
}
