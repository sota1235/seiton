import { and, eq } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import type { UserRole } from '@seiton/shared'
import { db } from '../index'
import { teamMembers } from '../schema/team-members'
import { teamSlackChannels } from '../schema/team-slack-channels'
import { teams } from '../schema/teams'
import { createAuditLog } from '../audit-log-helper'
import type { HumanActor } from '../actor'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'
import { TeamServiceError, findOwnedTeam } from './team-service'

/** 1 チームに設定できる通知チャンネルの数 */
export const TEAM_SLACK_CHANNEL_MAX = 10

type TeamRequester = { teamId: string; organizationId: string; userId: string; role: UserRole }

async function canManage({ teamId, userId, role }: TeamRequester): Promise<boolean> {
  if (role === 'admin') return true
  const member = await db.query.teamMembers.findFirst({
    columns: { id: true },
    where: and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)),
  })
  return member !== undefined
}

/**
 * 通知チャンネルを変更できるのは、org admin とそのチームのメンバー。
 * ロールの権限（team:manage_notifications）は全員が持つため、対象のチームはここで絞る
 */
export async function assertTeamNotificationsManageable(requester: TeamRequester): Promise<void> {
  await findOwnedTeam(requester.teamId, requester.organizationId)
  if (!(await canManage(requester))) {
    throw new TeamServiceError('このチームの通知チャンネルを変更する権限がありません', 'FORBIDDEN')
  }
}

export async function getTeamSlackChannels(
  requester: TeamRequester,
): Promise<{ channelIds: string[]; canManage: boolean }> {
  await findOwnedTeam(requester.teamId, requester.organizationId)
  const [rows, manageable] = await Promise.all([
    db
      .select({ channelId: teamSlackChannels.channelId })
      .from(teamSlackChannels)
      .where(eq(teamSlackChannels.teamId, requester.teamId))
      .orderBy(teamSlackChannels.createdAt, teamSlackChannels.id),
    canManage(requester),
  ])
  return { channelIds: rows.map((row) => row.channelId), canManage: manageable }
}

export type ChangeTeamSlackChannelParams = {
  actor: HumanActor
  teamId: string
  organizationId: string
  role: UserRole
  channelId: string
}

async function assertAddable(executor: Pick<typeof db, 'select'>, teamId: string, channelId: string): Promise<void> {
  const existing = await executor
    .select({ channelId: teamSlackChannels.channelId })
    .from(teamSlackChannels)
    .where(eq(teamSlackChannels.teamId, teamId))
  if (existing.some((row) => row.channelId === channelId)) {
    throw new TeamServiceError('このチャンネルはすでに追加されています', 'DUPLICATE_CHANNEL')
  }
  if (existing.length >= TEAM_SLACK_CHANNEL_MAX) {
    throw new TeamServiceError(`通知チャンネルは ${TEAM_SLACK_CHANNEL_MAX} 個まで設定できます`, 'TOO_MANY_CHANNELS')
  }
}

/** 追加できない操作で Slack App だけがチャンネルに参加しないよう、参加の前に権限・重複・上限を確かめる */
export async function assertTeamSlackChannelAddable(requester: TeamRequester, channelId: string): Promise<void> {
  await assertTeamNotificationsManageable(requester)
  await assertAddable(db, requester.teamId, channelId)
}

export async function addTeamSlackChannel(params: ChangeTeamSlackChannelParams): Promise<void> {
  const { actor, teamId, organizationId, role, channelId } = params
  await assertTeamNotificationsManageable({ teamId, organizationId, userId: actor.actorId, role })

  await db.transaction(async (tx) => {
    // 同時に追加されても上限と重複を正しく判定できるよう、チームの行をロックする
    const [team] = await tx.select({ id: teams.id }).from(teams).where(eq(teams.id, teamId)).for('update')
    if (!team) throw new TeamServiceError('チームが見つかりません', 'NOT_FOUND')
    await assertAddable(tx, teamId, channelId)

    await tx.insert(teamSlackChannels).values({ id: createId(), teamId, channelId })
    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.TEAM_SLACK_CHANNEL_ADD,
        resourceType: RESOURCE_TYPES.TEAM,
        resourceId: teamId,
        after: { channelId },
      },
      tx,
    )
  })
}

export async function removeTeamSlackChannel(params: ChangeTeamSlackChannelParams): Promise<void> {
  const { actor, teamId, organizationId, role, channelId } = params
  await assertTeamNotificationsManageable({ teamId, organizationId, userId: actor.actorId, role })

  await db.transaction(async (tx) => {
    const deleted = await tx
      .delete(teamSlackChannels)
      .where(and(eq(teamSlackChannels.teamId, teamId), eq(teamSlackChannels.channelId, channelId)))
      .returning({ id: teamSlackChannels.id })
    if (deleted.length === 0) return

    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.TEAM_SLACK_CHANNEL_REMOVE,
        resourceType: RESOURCE_TYPES.TEAM,
        resourceId: teamId,
        before: { channelId },
      },
      tx,
    )
  })
}
