import { NextResponse } from 'next/server'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { db, services, performEnrichment } from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { idSchema, credentialInputSchema } from '@/lib/schemas'

const bodySchema = z.object({
  locationId: idSchema,
  // モーダルでチェックした、同じ識別子の Location
  additionalLocationIds: z.array(idSchema).max(100).optional(),
  // Slack からは管理者を指定できない（入力したユーザーが管理者になる）
  credential: credentialInputSchema,
})

export const POST = withInternalAuth(
  { body: bodySchema, mapError: credentialErrorResponse },
  async ({ organizationId, userId, body }) => {
    const { locationId, additionalLocationIds, credential } = body

    const result = await performEnrichment({
      locationId,
      additionalLocationIds,
      organizationId,
      enrichment: credential,
      // Slack から入力したユーザーを既定の管理者にする
      createdByUserId: userId,
      enrichmentSource: 'slack',
      actor: { actorType: 'slack_user', actorId: userId },
      onlyUnlinked: true,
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
