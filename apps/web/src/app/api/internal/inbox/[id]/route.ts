import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import {
  db,
  inboxItems,
  risks,
  policies,
  identityLocations,
  integrations,
  identitySubstances,
  users,
} from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'

const paramsSchema = z.object({ id: z.string().min(1) })

export const GET = withInternalAuth(async (_req, ctx, { organizationId }) => {
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { id } = parsedParams.data

  const item = await db.query.inboxItems.findFirst({
    where: and(eq(inboxItems.id, id), eq(inboxItems.organizationId, organizationId)),
  })

  if (!item) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  // Risk + Policy
  let riskData: {
    id: string
    severity: string
    policyName: string
    policyDescription: string | null
  } | null = null

  if (item.riskId) {
    const risk = await db
      .select({
        id: risks.id,
        severity: risks.severity,
        policyName: policies.name,
        policyDescription: policies.description,
      })
      .from(risks)
      .innerJoin(policies, eq(risks.policyId, policies.id))
      .where(eq(risks.id, item.riskId))
      .then((rows) => rows[0] ?? null)

    riskData = risk
  }

  // Location + Integration
  let locationData: {
    id: string
    identifier: string
    path: string
    integrationType: string
    integrationName: string | null
  } | null = null

  if (item.locationId) {
    const location = await db
      .select({
        id: identityLocations.id,
        identifier: identityLocations.identifier,
        path: identityLocations.path,
        integrationType: identityLocations.integrationType,
        integrationName: integrations.displayName,
      })
      .from(identityLocations)
      .leftJoin(integrations, eq(identityLocations.integrationId, integrations.id))
      .where(eq(identityLocations.id, item.locationId))
      .then((rows) => rows[0] ?? null)

    locationData = location
  }

  // Substance + Owner's slackUserId
  let substanceData: {
    id: string
    ownerTeamName: string | null
    ownerSlackUserId: string | null
  } | null = null

  if (item.substanceId) {
    const substance = await db
      .select({
        id: identitySubstances.id,
        ownerTeamName: identitySubstances.ownerTeamName,
        ownerSlackUserId: users.slackUserId,
      })
      .from(identitySubstances)
      .leftJoin(users, eq(identitySubstances.ownerUserId, users.id))
      .where(eq(identitySubstances.id, item.substanceId))
      .then((rows) => rows[0] ?? null)

    substanceData = substance
  }

  return NextResponse.json({
    id: item.id,
    type: item.type,
    status: item.status,
    severity: item.severity,
    title: item.title,
    description: item.description,
    location: locationData,
    risk: riskData,
    substance: substanceData,
  })
})
