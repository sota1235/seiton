import { NextResponse } from 'next/server'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { db, users, performEnrichment, EnrichmentError } from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'
import { publishEnrichmentCompleted } from '@/lib/pubsub'

const bodySchema = z.object({
  locationId: z.string().min(1),
  slackUserId: z.string().min(1),
  substance: z.object({
    serviceName: z.string().min(1),
    keyType: z.string().min(1),
    purpose: z.string().optional(),
    permissions: z.string().optional(),
    ownerTeamName: z.string().optional(),
    sensitivityLevel: z.enum(['critical', 'high', 'medium', 'low']).optional(),
    rotationPeriodDays: z.number().int().positive().optional(),
    identifierHint: z.string().optional(),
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

    try {
      await publishEnrichmentCompleted({
        organizationId,
        substanceId: result.substance.id,
        locationIds: [locationId],
      })
    } catch (err) {
      console.error('[enrichment] Failed to publish enrichment-completed:', err)
    }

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
