import { createId } from '@paralleldrive/cuid2'
import { and, eq, inArray, isNull, ne } from 'drizzle-orm'
import {
  ISSUE_INTEGRATION_TYPES,
  isIssueIntegrationType,
  issueDestinationOf,
  issueLabelsError,
  uniqueIssueLabels,
  type IssueDestination,
  type IssueIntegrationType,
} from '@seiton/shared'
import { db } from '../index'
import type { HumanActor } from '../actor'
import { createAuditLog } from '../audit-log-helper'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { identityLocations } from '../schema/identity-locations'
import { integrations } from '../schema/integrations'
import { issueRules } from '../schema/issue-rules'
import { teams } from '../schema/teams'
import { IssueLinkError, type IssueSubject } from './issue-link-service'
import { resolveEffectiveMetadataForCredential } from './note-service'
import { TeamServiceError, canManageTeam, findOwnedTeam, type TeamRequester } from './team-service'

/**
 * 作成する Issue の設定を、対象のオーナーチームごとに決める（docs/specs/spec-issue-tracker.md §4・§6）。
 * 使うのは作成するときだけで、作成済みの Issue には影響しない
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** teamId の null は、オーナーチームの設定がないときの設定 */
type RuleKey = { organizationId: string; integrationType: IssueIntegrationType; teamId: string | null }

const ruleOf = ({ organizationId, integrationType, teamId }: RuleKey) =>
  and(
    eq(issueRules.organizationId, organizationId),
    eq(issueRules.integrationType, integrationType),
    teamId === null ? isNull(issueRules.ownerTeamId) : eq(issueRules.ownerTeamId, teamId),
  )

async function readLabels(key: RuleKey, executor: Pick<typeof db, 'select'> = db): Promise<string[]> {
  const [rule] = await executor.select({ labels: issueRules.labels }).from(issueRules).where(ruleOf(key))
  return rule?.labels ?? []
}

/** ラベルを置き換え、変える前の値を返す。変わらなければ null。呼び出し元が、同時に保存されないよう行をロックしておくこと */
async function replaceLabels(tx: Tx, key: RuleKey, labels: string[]): Promise<string[] | null> {
  const invalid = issueLabelsError(key.integrationType, labels)
  if (invalid) throw new IssueLinkError(invalid, 'INVALID_LABELS')
  const before = await readLabels(key, tx)
  if (JSON.stringify(before) === JSON.stringify(labels)) return null
  await tx.delete(issueRules).where(ruleOf(key))
  if (labels.length > 0) {
    await tx.insert(issueRules).values({
      id: createId(),
      organizationId: key.organizationId,
      integrationType: key.integrationType,
      ownerTeamId: key.teamId,
      labels,
    })
  }
  return before
}

export type TeamIssueLabels = {
  integrationType: IssueIntegrationType
  /** Issue を作る先。接続ごとに 1 つで、チームでは変えられない */
  destination: IssueDestination | null
  labels: string[]
}

const hasIssueIntegrationType = <T extends { type: string }>(row: T): row is T & { type: IssueIntegrationType } =>
  isIssueIntegrationType(row.type)

export async function getTeamIssueLabels(requester: TeamRequester): Promise<{
  canManage: boolean
  /** 接続中の種別ごとのラベル。接続のない種別は、設定しても使われないため返さない */
  integrations: TeamIssueLabels[]
}> {
  await findOwnedTeam(requester.teamId, requester.organizationId)
  const { organizationId, teamId } = requester
  const [connected, canManage] = await Promise.all([
    db
      .select({ type: integrations.type, config: integrations.config })
      .from(integrations)
      .where(and(
        eq(integrations.organizationId, organizationId),
        inArray(integrations.type, [...ISSUE_INTEGRATION_TYPES]),
        ne(integrations.status, 'disconnected'),
      ))
      .orderBy(integrations.type),
    canManageTeam(requester),
  ])
  return {
    canManage,
    integrations: await Promise.all(connected.filter(hasIssueIntegrationType).map(async ({ type: integrationType, config }) => ({
      integrationType,
      destination: issueDestinationOf(integrationType, config),
      labels: await readLabels({ organizationId, integrationType, teamId }),
    }))),
  }
}

/** 変更できるのは、org admin とそのチームのメンバー */
export async function saveTeamIssueLabels(params: Omit<TeamRequester, 'userId'> & {
  integrationType: IssueIntegrationType
  labels: string[]
  actor: HumanActor
}): Promise<void> {
  const { organizationId, teamId, role, integrationType, labels, actor } = params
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

    const before = await replaceLabels(tx, { organizationId, integrationType, teamId }, labels)
    if (before === null) return
    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.TEAM_ISSUE_LABELS_UPDATE,
        resourceType: RESOURCE_TYPES.TEAM,
        resourceId: teamId,
        before: { integrationType, issueLabels: before },
        after: { integrationType, issueLabels: labels },
      },
      tx,
    )
  })
}

/** オーナーチームがないか、チームにラベルが設定されていないときに付けるラベル */
export function getDefaultIssueLabels(organizationId: string, integrationType: IssueIntegrationType): Promise<string[]> {
  return readLabels({ organizationId, integrationType, teamId: null })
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
      .select({ type: integrations.type })
      .from(integrations)
      .where(and(
        eq(integrations.id, integrationId),
        eq(integrations.organizationId, organizationId),
        ne(integrations.status, 'disconnected'),
      ))
      .for('update')
    if (!integration || !isIssueIntegrationType(integration.type)) {
      throw new IssueLinkError('Issue 連携の接続が見つかりません', 'NOT_FOUND')
    }

    const before = await replaceLabels(tx, { organizationId, integrationType: integration.type, teamId: null }, labels)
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
export async function getIssueLabelsForSubject(params: {
  organizationId: string
  integrationType: IssueIntegrationType
  subject: IssueSubject
}): Promise<string[]> {
  const { organizationId, integrationType, subject } = params
  const teamIds = await ownerTeamIdsOf(organizationId, subject)
  const matched = teamIds.length === 0 ? [] : await db
    .select({ labels: issueRules.labels })
    .from(issueRules)
    .innerJoin(teams, eq(issueRules.ownerTeamId, teams.id))
    .where(and(
      eq(issueRules.organizationId, organizationId),
      eq(issueRules.integrationType, integrationType),
      inArray(issueRules.ownerTeamId, teamIds),
    ))
    .orderBy(teams.name)
  if (matched.length === 0) return getDefaultIssueLabels(organizationId, integrationType)
  return uniqueIssueLabels(matched.flatMap(({ labels }) => labels))
}
