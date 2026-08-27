import { NextResponse } from 'next/server'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { db, identityLocations, nhiLinks } from '@seiton/db'
import { withInternalAuth } from '@/lib/internal-api-auth'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ locationId: idSchema })

export const GET = withInternalAuth(async (_req, ctx, { organizationId }) => {
  const parsedParams = paramsSchema.safeParse(await ctx.params)
  if (!parsedParams.success) {
    return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  }
  const { locationId } = parsedParams.data

  const location = await db.query.identityLocations.findFirst({
    where: and(
      eq(identityLocations.id, locationId),
      eq(identityLocations.organizationId, organizationId),
    ),
    with: {
      integration: true,
      service: true,
      type: true,
      nhiLinks: {
        with: {
          credential: {
            with: {
              service: true,
            },
          },
        },
      },
    },
  })

  if (!location) {
    return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  }

  // 同一 identifier の未リンク Location を検索
  const sameIdentifierLocations = await db.query.identityLocations.findMany({
    where: and(
      eq(identityLocations.organizationId, organizationId),
      eq(identityLocations.identifier, location.identifier),
      isNull(identityLocations.archivedAt),
    ),
    with: {
      nhiLinks: true,
      integration: true,
      service: true,
    },
  })

  const unlinkedLocations = sameIdentifierLocations
    .filter((loc) => loc.nhiLinks.length === 0 && loc.id !== locationId)
    .map((loc) => ({
      id: loc.id,
      identifier: loc.identifier,
      serviceName: loc.service.name,
      path: loc.path,
      integrationName: loc.integration?.displayName ?? null,
    }))

  const linkedNhiLinks = await db.query.nhiLinks.findMany({
    where: eq(nhiLinks.locationId, locationId),
    with: {
      credential: {
        with: {
          service: true,
        },
      },
    },
  })

  const linkedCredential = linkedNhiLinks[0]?.credential ?? null

  return NextResponse.json({
    location: {
      id: location.id,
      identifier: location.identifier,
      serviceName: location.service.name,
      typeName: location.type.name,
      path: location.path,
      setterEmail: location.setterEmail,
      integrationName: location.integration?.displayName ?? null,
    },
    credential: linkedCredential
      ? { id: linkedCredential.id, serviceName: linkedCredential.service.name }
      : null,
    unlinkedLocations,
  })
})
