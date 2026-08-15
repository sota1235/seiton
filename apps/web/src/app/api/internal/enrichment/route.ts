import { NextResponse } from 'next/server'
import { z } from 'zod'
import { and, eq } from 'drizzle-orm'
import { db, users, services, performEnrichment } from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'
import { credentialErrorResponse } from '@/lib/credential-errors'
import {
  idSchema,
  slackUserIdSchema,
  serviceIdSchema,
  keyTypeIdSchema,
  purposeSchema,
  permissionsSchema,
  sensitivityLevelSchema,
  rotationPeriodDaysSchema,
  identifierHintSchema,
} from '@/lib/schemas'

const bodySchema = z.object({
  locationId: idSchema,
  slackUserId: slackUserIdSchema,
  credential: z.object({
    serviceId: serviceIdSchema,
    keyTypeId: keyTypeIdSchema,
    purpose: purposeSchema.optional(),
    permissions: permissionsSchema.optional(),
    ownerTeamId: idSchema.optional(),
    sensitivityLevel: sensitivityLevelSchema.optional(),
    rotationPeriodDays: rotationPeriodDaysSchema.optional(),
    identifierHint: identifierHintSchema.optional(),
  }),
})

export const POST = withInternalAuth(async (req, _ctx, { organizationId }) => {
  const body = await req.json()
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { locationId, slackUserId, credential } = parsed.data

  // slackUserId → users テーブルから users.id を検索
  // organizationId で絞らないと他組織のユーザーが監査ログの actor として記録されうる
  const user = await db.query.users.findFirst({
    where: and(eq(users.slackUserId, slackUserId), eq(users.organizationId, organizationId)),
  })

  try {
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
  } catch (err) {
    const errorResponse = credentialErrorResponse(err)
    if (errorResponse) return errorResponse
    throw err
  }
})
