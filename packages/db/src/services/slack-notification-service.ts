import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { union } from 'drizzle-orm/pg-core'
import { db } from '../index'
import { credentialAdmins } from '../schema/credential-admins'
import { noteAdmins } from '../schema/note-admins'
import { organizations } from '../schema/organizations'
import { teamSlackChannels } from '../schema/team-slack-channels'
import { teams } from '../schema/teams'
import { users } from '../schema/users'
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

export type DeadlineDmRecipient = { organizationId: string; userId: string; email: string }

/** 期限の DM を有効にした組織に在籍し、Credential かノートの管理者になっている人 */
export async function listDeadlineDmRecipients(): Promise<DeadlineDmRecipient[]> {
  const fields = { organizationId: users.organizationId, userId: users.id, email: users.email }
  const isRecipient = and(eq(organizations.deadlineDmEnabled, true), isNull(users.removedAt))
  // 両方の管理者になっている人は、union で 1 行にまとまる
  return union(
    db
      .select(fields)
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.organizationId))
      .innerJoin(credentialAdmins, eq(credentialAdmins.userId, users.id))
      .where(isRecipient),
    db
      .select(fields)
      .from(users)
      .innerJoin(organizations, eq(organizations.id, users.organizationId))
      .innerJoin(noteAdmins, eq(noteAdmins.userId, users.id))
      .where(isRecipient),
  )
}

export type UpdateDeadlineDmParams = { actor: Actor; organizationId: string; enabled: boolean }

export async function updateDeadlineDm({ actor, organizationId, enabled }: UpdateDeadlineDmParams): Promise<void> {
  await db.transaction(async (tx) => {
    const [current] = await tx
      .select({ enabled: organizations.deadlineDmEnabled })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .for('update')
    if (!current || current.enabled === enabled) return

    await tx
      .update(organizations)
      .set({ deadlineDmEnabled: enabled, updatedAt: new Date() })
      .where(eq(organizations.id, organizationId))
    await createAuditLog(
      {
        organizationId,
        actor,
        action: AUDIT_ACTIONS.DEADLINE_DM_UPDATE,
        resourceType: RESOURCE_TYPES.ORGANIZATION,
        resourceId: organizationId,
        before: { enabled: current.enabled },
        after: { enabled },
      },
      tx,
    )
  })
}
