import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { db, inboxItems, identityLocations } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { getSlackClient, lookupSlackUserByEmail } from '@/lib/slack'
import { buildEnrichmentDmBlocks } from '@/lib/slack-messages'

export const POST = withAuth(async (_req, ctx, { organizationId }) => {
  const params = await ctx.params
  const id = params['id']
  if (!id) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }

  // inbox_item を取得
  const item = await db.query.inboxItems.findFirst({
    where: and(
      eq(inboxItems.id, id),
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

  // setterEmail で Slack User ID を特定
  if (!location.setterEmail) {
    return NextResponse.json(
      { error: 'この Location には setter_email が設定されていないため、Slack DM を送信できません' },
      { status: 400 },
    )
  }

  const slackUserId = await lookupSlackUserByEmail(location.setterEmail)
  if (!slackUserId) {
    return NextResponse.json(
      { error: `Slack ユーザーが見つかりません: ${location.setterEmail}` },
      { status: 400 },
    )
  }

  // DM 送信
  const slack = getSlackClient()
  const blocks = buildEnrichmentDmBlocks({
    locationIdentifier: location.identifier,
    locationPath: location.path,
    integrationType: location.integrationType,
    inboxItemId: id,
    locationId: location.id,
  })

  await slack.chat.postMessage({
    channel: slackUserId,
    text: 'NHI の情報登録をお願いします',
    blocks,
  })

  // inbox_items を更新
  const now = new Date()
  await db
    .update(inboxItems)
    .set({
      slackDmSentAt: now,
      slackDmTargetUserId: slackUserId,
      status: 'in_progress',
      updatedAt: now,
    })
    .where(eq(inboxItems.id, id))

  return NextResponse.json({ ok: true })
})
