import { NextResponse } from 'next/server'
import { z } from 'zod'
import { and, eq, sql } from 'drizzle-orm'
import { db, inboxItems, identityLocations } from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'
import { idSchema, slackUserIdSchema } from '@/lib/schemas'
import { getSlackClient } from '@/lib/slack'
import { buildEnrichmentDmBlocks } from '@/lib/slack-messages'

const bodySchema = z.object({
  inboxItemId: idSchema,
  targetSlackUserId: slackUserIdSchema,
})

export const POST = withInternalAuth(async (req, _ctx, { organizationId }) => {
  const body = await req.json()
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { inboxItemId, targetSlackUserId } = parsed.data

  // inbox_item を取得
  const item = await db.query.inboxItems.findFirst({
    where: and(
      eq(inboxItems.id, inboxItemId),
      eq(inboxItems.organizationId, organizationId),
    ),
  })

  if (!item) {
    return NextResponse.json({ error: 'Inbox item not found' }, { status: 404 })
  }

  if (!item.locationId) {
    return NextResponse.json({ error: 'Inbox item has no associated location' }, { status: 400 })
  }

  // Location を取得
  const location = await db.query.identityLocations.findFirst({
    where: eq(identityLocations.id, item.locationId),
    with: {
      integration: true,
    },
  })

  if (!location) {
    return NextResponse.json({ error: 'Location not found' }, { status: 404 })
  }

  // DM 送信
  const slack = getSlackClient()
  const blocks = buildEnrichmentDmBlocks({
    locationIdentifier: location.identifier,
    locationPath: location.path,
    integrationType: location.integrationType,
    inboxItemId,
    locationId: location.id,
  })

  await slack.chat.postMessage({
    channel: targetSlackUserId,
    text: 'NHI の情報登録をお願いします',
    blocks,
  })

  // inbox_items を更新
  const now = new Date()
  await db
    .update(inboxItems)
    .set({
      slackDmTargetUserId: targetSlackUserId,
      slackDmSentAt: now,
      slackDmForwardedCount: sql`${inboxItems.slackDmForwardedCount} + 1`,
      status: 'in_progress',
      updatedAt: now,
    })
    .where(eq(inboxItems.id, inboxItemId))

  return NextResponse.json({ ok: true })
})
