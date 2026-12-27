import { eq, isNotNull } from 'drizzle-orm'
import { db } from '../index'
import { organizations } from '../schema/organizations'
import { createAuditLog } from '../audit-log-helper'
import type { Actor } from '../actor'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

export type SlackNotificationTarget = { organizationId: string; channelId: string }

/** 通知先のチャンネルを設定している組織の一覧 */
export async function listSlackNotificationTargets(): Promise<SlackNotificationTarget[]> {
  const rows = await db
    .select({ organizationId: organizations.id, channelId: organizations.slackNotificationChannelId })
    .from(organizations)
    .where(isNotNull(organizations.slackNotificationChannelId))
  return rows.flatMap(({ organizationId, channelId }) => (channelId ? [{ organizationId, channelId }] : []))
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
