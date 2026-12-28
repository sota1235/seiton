import { NextResponse } from 'next/server'
import { z } from 'zod'
import { and, eq, isNull } from 'drizzle-orm'
import { db, users, services, performEnrichment } from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { idSchema, slackUserIdSchema, credentialInputSchema } from '@/lib/schemas'

const bodySchema = z.object({
  locationId: idSchema,
  slackUserId: slackUserIdSchema,
  // モーダルでチェックした、同じ識別子の Location
  additionalLocationIds: z.array(idSchema).max(100).optional(),
  // Slack からは管理者を指定できない（入力したユーザーが管理者になる）
  credential: credentialInputSchema,
})

export const POST = withInternalAuth(
  { body: bodySchema, mapError: credentialErrorResponse },
  async ({ organizationId, body }) => {
    const { locationId, slackUserId, additionalLocationIds, credential } = body

    // slackUserId → users テーブルから users.id を検索
    // organizationId で絞らないと他組織のユーザーが監査ログの actor として記録されうる
    const user = await db.query.users.findFirst({
      where: and(eq(users.slackUserId, slackUserId), eq(users.organizationId, organizationId), isNull(users.removedAt)),
    })

    const result = await performEnrichment({
      locationId,
      additionalLocationIds,
      organizationId,
      enrichment: credential,
      // Slack から入力したユーザーを既定の管理者にする（特定できない場合は管理者なし）
      createdByUserId: user?.id ?? null,
      enrichmentSource: 'slack',
      actor: { actorType: 'slack_user', actorId: user?.id ?? null },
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
