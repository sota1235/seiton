import { NextResponse } from 'next/server'
import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { db, users, performEnrichment, EnrichmentError } from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'

const bodySchema = z.object({
  locationId: z.string().min(1).max(36),
  slackUserId: z.string().min(1).max(50),
  substance: z.object({
    serviceName: z.string().min(1).max(200),
    keyType: z.string().min(1).max(50),
    purpose: z.string().max(500).optional(),
    permissions: z.string().max(2000).optional(),
    ownerTeamName: z.string().max(100).optional(),
    sensitivityLevel: z.enum(['critical', 'high', 'medium', 'low']).optional(),
    rotationPeriodDays: z.number().int().positive().optional(),
    identifierHint: z.string().max(20).optional(),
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
