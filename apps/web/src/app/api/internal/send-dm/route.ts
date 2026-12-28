import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { describeError } from '@seiton/shared/describe-error'
import { db, identityLocations } from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'
import { getSlackClient } from '@/lib/slack'
import { buildEnrichmentDmBlocks } from '@/lib/slack-messages'
import { resolveSlackMember } from '@/lib/slack-members'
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
 * 送れるのは、操作した人と同じ組織のメンバーだけ。
 * 転送先ユーザーに対して、同じ Location の enrichment 依頼 DM を送り直す。
 */
export const POST = withInternalAuth({ body: bodySchema }, async ({ organizationId, body }) => {
  const { inboxItemId, locationId, targetSlackUserId } = body

  const location = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, locationId),
      eq(identityLocations.organizationId, organizationId),
      isNull(identityLocations.archivedAt),
    ),
    with: {
      service: true,
      nhiLinks: { columns: { id: true }, limit: 1 },
    },
  })

  if (!location) {
    return NextResponse.json({ error: 'Not Found', code: 'LOCATION_NOT_FOUND' }, { status: 404 })
  }
  if (location.nhiLinks.length > 0) {
    return NextResponse.json({ error: 'Already linked', code: 'ALREADY_LINKED' }, { status: 409 })
  }

  try {
    // DM には Location の名前とパスが載るため、同じ組織のメンバーにだけ送る
    const target = await resolveSlackMember(targetSlackUserId)
    if (target?.organizationId !== organizationId) {
      return NextResponse.json({ error: 'Target is not a member', code: 'TARGET_NOT_A_MEMBER' }, { status: 400 })
    }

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
    console.error('[send-dm] Failed to send a DM:', describeError(err))
    return NextResponse.json({ error: 'Failed to send DM' }, { status: 502 })
  }

  return NextResponse.json({ success: true })
})
