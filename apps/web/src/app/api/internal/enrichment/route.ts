import { NextResponse } from 'next/server'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { db, users, performEnrichment, EnrichmentError } from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'
import {
  idSchema,
  slackUserIdSchema,
  serviceNameSchema,
  keyTypeSchema,
  purposeSchema,
  permissionsSchema,
  ownerTeamNameSchema,
  sensitivityLevelSchema,
  rotationPeriodDaysSchema,
  identifierHintSchema,
} from '@/lib/schemas'

const bodySchema = z.object({
  locationId: idSchema,
  slackUserId: slackUserIdSchema,
  substance: z.object({
    serviceName: serviceNameSchema,
    keyType: keyTypeSchema,
    purpose: purposeSchema.optional(),
    permissions: permissionsSchema.optional(),
    ownerTeamName: ownerTeamNameSchema.optional(),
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

  const { locationId, slackUserId, substance } = parsed.data

  // slackUserId → users テーブルから users.id を検索
  const user = await db.query.users.findFirst({
    where: eq(users.slackUserId, slackUserId),
  })

  try {
    const result = await performEnrichment({
      locationId,
      organizationId,
      enrichment: substance,
      enrichmentSource: 'slack',
      actorType: 'slack_user',
      actorId: user?.id ?? null,
    })

    return NextResponse.json(result)
  } catch (err) {
    if (err instanceof EnrichmentError) {
      if (err.code === 'NOT_FOUND') {
        return NextResponse.json({ error: err.message }, { status: 404 })
      }
      return NextResponse.json({ error: err.message }, { status: 400 })
    }
    throw err
  }
})
