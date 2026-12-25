import { NextResponse } from 'next/server'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { db, services, performEnrichment } from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'
import { resolveSlackUser } from '@/lib/slack-users'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { idSchema, slackUserIdSchema, credentialInputSchema } from '@/lib/schemas'

const bodySchema = z.object({
  locationId: idSchema,
  slackUserId: slackUserIdSchema,
  // Slack からは管理者を指定できない（入力したユーザーが管理者になる）
  credential: credentialInputSchema,
})

export const POST = withInternalAuth(
  { body: bodySchema, mapError: credentialErrorResponse },
  async ({ organizationId, body }) => {
    const { locationId, slackUserId, credential } = body

    // Slack で回答した人を、この組織の seiton ユーザーに対応付ける（監査ログの操作者と既定の管理者）。
    // 対応するユーザーがいない場合（seiton にサインインしたことがない人）は null になる
    const user = await resolveSlackUser({ organizationId, slackUserId })

    const result = await performEnrichment({
      locationId,
      organizationId,
      enrichment: credential,
      // Slack から入力したユーザーを既定の管理者にする（特定できない場合は管理者なし）
      createdByUserId: user?.id ?? null,
      enrichmentSource: 'slack',
      actorType: 'slack_user',
      actorId: user?.id ?? null,
    })

    // レスポンスにサービス名を含める（Slack App がメッセージ表示に使用）
    const service = await db.query.services.findFirst({
      where: eq(services.id, result.credential.serviceId),
    })

    return NextResponse.json({
      credential: {
        id: result.credential.id,
        serviceName: service?.name ?? '',
      },
      linkedLocationCount: result.linkedLocationCount,
    })
  },
)
