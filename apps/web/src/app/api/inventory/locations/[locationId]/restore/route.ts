import { NextResponse } from 'next/server'
import { z } from 'zod'
import { restoreManualLocation } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ locationId: idSchema })

/**
 * アーカイブ済みの手動 Location を復元する（spec-inventory-lifecycle.md §3.1 / §9）。
 * 同一識別子の active 行がある場合は 409（DUPLICATE）を返す
 */
export const POST = withAuth(
  { permission: ['inventory', 'update'], params: paramsSchema, mapError: credentialErrorResponse },
  async ({ organizationId, userId, params }) => {
    await restoreManualLocation({
      locationId: params.locationId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json({ success: true })
  },
)
