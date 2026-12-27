import { eq, isNotNull } from 'drizzle-orm'
import { db } from '../index'
import { organizations } from '../schema/organizations'
import { teamSlackChannels } from '../schema/team-slack-channels'
import { teams } from '../schema/teams'
import { createAuditLog } from '../audit-log-helper'
import type { Actor } from '../actor'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

export type SlackNotificationTarget = {
  organizationId: string
  /** null は組織のチャンネル。通知チャンネルのあるチームが管理していない Credential の分を送る */
  team: { id: string; name: string } | null
  channelIds: string[]
}

/** 通知先のチャンネルを設定している、組織とチームの一覧 */
export async function listSlackNotificationTargets(): Promise<SlackNotificationTarget[]> {
  const [organizationRows, teamRows] = await Promise.all([
    db
      .select({ organizationId: organizations.id, channelId: organizations.slackNotificationChannelId })
      .from(organizations)
      .where(isNotNull(organizations.slackNotificationChannelId)),
    db
      .select({
        organizationId: teams.organizationId,
        teamId: teams.id,
        teamName: teams.name,
        channelId: teamSlackChannels.channelId,
      })
      .from(teamSlackChannels)
      .innerJoin(teams, eq(teams.id, teamSlackChannels.teamId))
      .orderBy(teams.id, teamSlackChannels.createdAt, teamSlackChannels.id),
  ])

  const byTeam = new Map<string, SlackNotificationTarget>()
  for (const { organizationId, teamId, teamName, channelId } of teamRows) {
    const target = byTeam.get(teamId) ?? { organizationId, team: { id: teamId, name: teamName }, channelIds: [] }
    target.channelIds.push(channelId)
    byTeam.set(teamId, target)
  }
  return [
    ...organizationRows.flatMap(({ organizationId, channelId }) =>
      channelId ? [{ organizationId, team: null, channelIds: [channelId] }] : [],
    ),
    ...byTeam.values(),
  ]
}

export async function getSlackNotificationChannel(organizationId: string): Promise<string | null> {
  const organization = await db.query.organizations.findFirst({
    where: eq(organizations.id, organizationId),
    columns: { slackNotificationChannelId: true },
  })
  return organization?.slackNotificationChannelId ?? null
}

export type UpdateSlackNotificationChannelParams = {
  actor: Actor
  organizationId: string
  /** null で通知を止める */
  channelId: string | null
}

export async function updateSlackNotificationChannel(params: UpdateSlackNotificationChannelParams): Promise<void> {
  const { actor, organizationId, channelId } = params
  await db.transaction(async (tx) => {
    const [current] = await tx
      .select({ channelId: organizations.slackNotificationChannelId })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .for('update')
    if (!current || current.channelId === channelId) return

    await tx
      .update(organizations)
      .set({ slackNotificationChannelId: channelId, updatedAt: new Date() })
      .where(eq(organizations.id, organizationId))
    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.SLACK_NOTIFICATION_CHANNEL_UPDATE,
        resourceType: RESOURCE_TYPES.ORGANIZATION,
        resourceId: organizationId,
        before: { channelId: current.channelId },
        after: { channelId },
      },
      tx,
    )
  })
}
