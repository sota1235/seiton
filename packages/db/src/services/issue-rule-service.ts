import { createId } from '@paralleldrive/cuid2'
import { and, eq, inArray, isNull, ne } from 'drizzle-orm'
import { ISSUE_INTEGRATION_TYPE, uniqueIssueLabels } from '@seiton/shared'
import { db } from '../index'
import type { HumanActor } from '../actor'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { identityLocations } from '../schema/identity-locations'
import { integrations } from '../schema/integrations'
import { issueRules } from '../schema/issue-rules'
import { teams } from '../schema/teams'
import { IssueLinkError, findIssueIntegration, type IssueSubject } from './issue-link-service'
import { resolveEffectiveMetadataForCredential } from './note-service'
import { TeamServiceError, canManageTeam, findOwnedTeam, type TeamRequester } from './team-service'

/**
 * 作成する Issue の設定を、対象のオーナーチームごとに決める（docs/specs/spec-issue-tracker.md §4・§6）。
 * 使うのは作成するときだけで、作成済みの Issue には影響しない
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** teamId の null は、オーナーチームの設定がないときの設定 */
const ruleOf = (organizationId: string, teamId: string | null) =>
  and(
    eq(issueRules.organizationId, organizationId),
    eq(issueRules.integrationType, ISSUE_INTEGRATION_TYPE),
    teamId === null ? isNull(issueRules.ownerTeamId) : eq(issueRules.ownerTeamId, teamId),
  )

async function readLabels(
  organizationId: string,
  teamId: string | null,
  executor: Pick<typeof db, 'select'> = db,
): Promise<string[]> {
  const [rule] = await executor.select({ labels: issueRules.labels }).from(issueRules).where(ruleOf(organizationId, teamId))
  return rule?.labels ?? []
}

/** ラベルを置き換え、変える前の値を返す。変わらなければ null。呼び出し元が、同時に保存されないよう行をロックしておくこと */
async function replaceLabels(
  tx: Tx,
  organizationId: string,
  teamId: string | null,
  labels: string[],
): Promise<string[] | null> {
  const before = await readLabels(organizationId, teamId, tx)
  if (JSON.stringify(before) === JSON.stringify(labels)) return null
  await tx.delete(issueRules).where(ruleOf(organizationId, teamId))
  if (labels.length > 0) {
    await tx.insert(issueRules).values({
      id: createId(),
      organizationId,
      integrationType: ISSUE_INTEGRATION_TYPE,
      ownerTeamId: teamId,
      labels,
    })
  }
  return before
}

export async function getTeamIssueLabels(requester: TeamRequester): Promise<{
  labels: string[]
  canManage: boolean
  /** Issue 用の接続があるか。なければ、設定しても使われない */
  isConnected: boolean
}> {
  await findOwnedTeam(requester.teamId, requester.organizationId)
  const [labels, canManage, integration] = await Promise.all([
    readLabels(requester.organizationId, requester.teamId),
    canManageTeam(requester),
    findIssueIntegration(requester.organizationId),
  ])
  return { labels, canManage, isConnected: integration !== undefined }
}

/** 変更できるのは、org admin とそのチームのメンバー */
export async function saveTeamIssueLabels(params: Omit<TeamRequester, 'userId'> & {
  labels: string[]
  actor: HumanActor
}): Promise<void> {
  const { organizationId, teamId, role, labels, actor } = params
  await findOwnedTeam(teamId, organizationId)
  if (!(await canManageTeam({ organizationId, teamId, role, userId: actor.actorId }))) {
    throw new TeamServiceError('このチームの Issue のラベルを変更する権限がありません', 'FORBIDDEN')
  }

  await db.transaction(async (tx) => {
    const [team] = await tx
      .select({ id: teams.id })
      .from(teams)
      .where(and(eq(teams.id, teamId), eq(teams.organizationId, organizationId)))
      .for('update')
    if (!team) throw new TeamServiceError('チームが見つかりません', 'NOT_FOUND')

    const before = await replaceLabels(tx, organizationId, teamId, labels)
    if (before === null) return
    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.TEAM_ISSUE_LABELS_UPDATE,
        resourceType: RESOURCE_TYPES.TEAM,
        resourceId: teamId,
        before: { issueLabels: before },
        after: { issueLabels: labels },
      },
      tx,
    )
  })
}

/** オーナーチームがないか、チームにラベルが設定されていないときに付けるラベル */
export function getDefaultIssueLabels(organizationId: string): Promise<string[]> {
  return readLabels(organizationId, null)
}

export async function saveDefaultIssueLabels(params: {
  organizationId: string
  integrationId: string
  labels: string[]
  actor: HumanActor
}): Promise<void> {
  const { organizationId, integrationId, labels, actor } = params
  await db.transaction(async (tx) => {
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
    if (!integration) throw new IssueLinkError('GitHub Issues の接続が見つかりません', 'NOT_FOUND')

    const before = await replaceLabels(tx, organizationId, null, labels)
    if (before === null) return
    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.INTEGRATION_CONFIG_UPDATE,
        resourceType: RESOURCE_TYPES.INTEGRATION,
        resourceId: integrationId,
        before: { config: { defaultIssueLabels: before } },
        after: { config: { defaultIssueLabels: labels } },
      },
      tx,
    )
  })
}

/** Credential は、自身に設定がなければ所属するノートの管理チームを使う。複数のノートに入っていれば複数になる */
async function ownerTeamIdsOf(organizationId: string, subject: IssueSubject): Promise<string[]> {
  if (subject.type === 'credential') {
    return (await resolveEffectiveMetadataForCredential(subject.id, organizationId))?.ownerTeamIds ?? []
  }
  const [location] = await db
    .select({ ownerTeamId: identityLocations.ownerTeamId })
    .from(identityLocations)
    .where(and(eq(identityLocations.id, subject.id), eq(identityLocations.organizationId, organizationId)))
  return location?.ownerTeamId ? [location.ownerTeamId] : []
}

/** 対象から作る Issue に付けるラベル */
export async function getIssueLabelsForSubject(organizationId: string, subject: IssueSubject): Promise<string[]> {
  const teamIds = await ownerTeamIdsOf(organizationId, subject)
  const matched = teamIds.length === 0 ? [] : await db
    .select({ labels: issueRules.labels })
    .from(issueRules)
    .innerJoin(teams, eq(issueRules.ownerTeamId, teams.id))
    .where(and(
      eq(issueRules.organizationId, organizationId),
      eq(issueRules.integrationType, ISSUE_INTEGRATION_TYPE),
      inArray(issueRules.ownerTeamId, teamIds),
    ))
    .orderBy(teams.name)
  if (matched.length === 0) return getDefaultIssueLabels(organizationId)
  return uniqueIssueLabels(matched.flatMap(({ labels }) => labels))
}
