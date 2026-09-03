import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityLocations } from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'
import { getSlackClient } from '@/lib/slack'
import { buildEnrichmentDmBlocks } from '@/lib/slack-messages'
import { idSchema, slackUserIdSchema } from '@/lib/schemas'

const bodySchema = z.object({
  inboxItemId: idSchema,
  locationId: idSchema,
  targetSlackUserId: slackUserIdSchema,
})

/**
 * enrichment 依頼 DM を別の担当者に転送する。
 *
 * Slack の「わからない / 担当者でない」から転送先を選んだときに slack-app が呼ぶ。
 * 転送先ユーザーに対して、同じ Location の enrichment 依頼 DM を送り直す。
 */
export const POST = withInternalAuth(async (req, _ctx, { organizationId }) => {
  const parsed = bodySchema.safeParse(await req.json())
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { inboxItemId, locationId, targetSlackUserId } = parsed.data

  const location = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, locationId),
      eq(identityLocations.organizationId, organizationId),
      isNull(identityLocations.archivedAt),
    ),
    with: {
      service: true,
    },
  })

  if (!location) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  try {
    await getSlackClient().chat.postMessage({
      channel: targetSlackUserId,
      text: '🔑 NHI の情報登録をお願いします',
      blocks: buildEnrichmentDmBlocks({
        locationIdentifier: location.identifier,
        locationPath: location.path,
        serviceName: location.service.name,
        inboxItemId,
        locationId,
      }),
    })
  } catch (err) {
    console.error('[send-dm] Failed to post message to Slack:', err)
    return NextResponse.json({ error: 'Failed to send DM' }, { status: 502 })
  }

  return NextResponse.json({ success: true })
})
