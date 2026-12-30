import { createId } from '@paralleldrive/cuid2'
import { and, asc, eq, inArray, ne } from 'drizzle-orm'
import { ISSUE_INTEGRATION_TYPE, uniqueIssueLabels } from '@seiton/shared'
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

/**
 * 作成する Issue の設定を、対象のオーナーチームごとに決める（docs/specs/spec-issue-tracker.md §4・§6）。
 * 使うのは作成するときだけで、作成済みの Issue には影響しない
 */

export type IssueRule = {
  /** null は、どのチームの設定も当てはまらないときの設定 */
  team: { id: string; name: string } | null
  labels: string[]
}
export type IssueRuleInput = { teamId: string | null; labels: string[] }

type IssueRuleScope = { organizationId: string; integrationId: string }

/** チーム名の順。チームの決まっていない設定は最後にする */
export async function listIssueRules(
  { organizationId, integrationId }: IssueRuleScope,
  executor: Pick<typeof db, 'select'> = db,
): Promise<IssueRule[]> {
  const rows = await executor
    .select({ teamId: teams.id, teamName: teams.name, labels: issueRules.labels })
    .from(issueRules)
    .leftJoin(teams, eq(issueRules.ownerTeamId, teams.id))
    .where(and(eq(issueRules.organizationId, organizationId), eq(issueRules.integrationId, integrationId)))
    .orderBy(asc(teams.name))
  return rows.map(({ teamId, teamName, labels }) => ({
    team: teamId !== null && teamName !== null ? { id: teamId, name: teamName } : null,
    labels,
  }))
}

/** 監査ログに残す形。後から改名・削除されても読めるよう、ID ではなく名前を残す */
const auditRules = (rules: IssueRule[]) => rules.map(({ team, labels }) => ({ team: team?.name ?? null, labels }))

/** 設定をまとめて置き換える。渡さなかったチームの設定は消える */
export async function saveIssueRules(
  params: IssueRuleScope & { rules: IssueRuleInput[]; actor: HumanActor },
): Promise<void> {
  const { organizationId, integrationId, rules, actor } = params
  await db.transaction(async (tx) => {
    // 同時に保存されても、片方の内容だけが残るようにする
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

    const teamIds = rules.flatMap(({ teamId }) => (teamId === null ? [] : [teamId]))
    if (teamIds.length > 0) {
      const owned = await tx
        .select({ id: teams.id })
        .from(teams)
        .where(and(eq(teams.organizationId, organizationId), inArray(teams.id, teamIds)))
        // 保存の途中でチームが削除されないようにする
        .for('share')
      if (owned.length !== teamIds.length) {
        throw new IssueLinkError('チームが見つかりません。画面を読み込み直してください', 'NOT_FOUND')
      }
    }

    const scope = { organizationId, integrationId }
    const before = auditRules(await listIssueRules(scope, tx))
    await tx
      .delete(issueRules)
      .where(and(eq(issueRules.organizationId, organizationId), eq(issueRules.integrationId, integrationId)))
    if (rules.length > 0) {
      await tx.insert(issueRules).values(
        rules.map(({ teamId, labels }) => ({ ...scope, id: createId(), ownerTeamId: teamId, labels })),
      )
    }
    const after = auditRules(await listIssueRules(scope, tx))
    if (JSON.stringify(before) === JSON.stringify(after)) return

    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.INTEGRATION_CONFIG_UPDATE,
        resourceType: RESOURCE_TYPES.INTEGRATION,
        resourceId: integrationId,
        before: { config: { issueRules: before } },
        after: { config: { issueRules: after } },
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
export async function getIssueLabelsForSubject(
  params: IssueRuleScope & { subject: IssueSubject },
): Promise<string[]> {
  const { organizationId, integrationId, subject } = params
  const [rules, teamIds] = await Promise.all([
    listIssueRules({ organizationId, integrationId }),
    ownerTeamIdsOf(organizationId, subject),
  ])
  const matched = rules.filter(({ team }) => team !== null && teamIds.includes(team.id))
  const applied = matched.length > 0 ? matched : rules.filter(({ team }) => team === null)
  return uniqueIssueLabels(applied.flatMap(({ labels }) => labels))
}
