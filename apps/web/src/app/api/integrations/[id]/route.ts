import { type NextRequest, NextResponse } from 'next/server'
import { and, eq, inArray } from 'drizzle-orm'
import { z } from 'zod'
import {
  db,
  integrations,
  identityLocations,
  identityCredentials,
  nhiLinks,
  scanLogs,
  locationAdmins,
  credentialAdmins,
} from '@seiton/db'
import { deleteCredential } from '@seiton/credentials-db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ id: idSchema })

export const DELETE = withAuth(async (req: NextRequest, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'integration', 'delete')
  if (forbidden) return forbidden

  const { organizationId } = authCtx
  const parsed = paramsSchema.safeParse(await ctx.params)
  if (!parsed.success) return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  const { id } = parsed.data

  const deleteAssociatedData = req.nextUrl.searchParams.get('deleteAssociatedData') === 'true'

  const deleted = await db.transaction(async (tx) => {
    // 対象の identity_locations ID を取得
    const locations = await tx
      .select({ id: identityLocations.id })
      .from(identityLocations)
      .where(eq(identityLocations.integrationId, id))
    const locationIds = locations.map((l) => l.id)

    if (locationIds.length > 0) {
      if (deleteAssociatedData) {
        // nhi_links から対象の credential ID を取得
        const links = await tx
          .select({ credentialId: nhiLinks.credentialId })
          .from(nhiLinks)
          .where(inArray(nhiLinks.locationId, locationIds))
        const credentialIds = [...new Set(links.map((l) => l.credentialId))]

        // FK 順に削除: credential_admins → location_admins → nhi_links → identity_credentials → identity_locations
        if (credentialIds.length > 0) {
          await tx.delete(credentialAdmins).where(inArray(credentialAdmins.credentialId, credentialIds))
        }
        await tx.delete(locationAdmins).where(inArray(locationAdmins.locationId, locationIds))
        await tx.delete(nhiLinks).where(inArray(nhiLinks.locationId, locationIds))
        if (credentialIds.length > 0) {
          await tx.delete(identityCredentials).where(inArray(identityCredentials.id, credentialIds))
        }
      } else {
        // 関連データ保持: location_admins → nhi_links → identity_locations のみ削除
        await tx.delete(locationAdmins).where(inArray(locationAdmins.locationId, locationIds))
        await tx.delete(nhiLinks).where(inArray(nhiLinks.locationId, locationIds))
      }

      await tx.delete(identityLocations).where(eq(identityLocations.integrationId, id))
    }

    await tx.delete(scanLogs).where(eq(scanLogs.integrationId, id))

    const [row] = await tx
      .delete(integrations)
      .where(and(eq(integrations.id, id), eq(integrations.organizationId, organizationId)))
      .returning()
    return row
  })

  if (!deleted) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  // credentials DB からも削除（別 DB なのでトランザクション外）
  await deleteCredential(id, organizationId)

  return new NextResponse(null, { status: 204 })
})
