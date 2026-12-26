import { NextResponse } from 'next/server'
import { z } from 'zod'
import { restoreCredential } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { credentialErrorResponse } from '@/lib/credential-errors'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ credentialId: idSchema })

/** アーカイブ済み Credential を稼働中に戻す（spec-inventory-lifecycle.md §3.1） */
export const POST = withAuth(
  { permission: ['inventory', 'update'], params: paramsSchema, mapError: credentialErrorResponse },
  async ({ organizationId, userId, params }) => {
    await restoreCredential({
      credentialId: params.credentialId,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })
    return NextResponse.json({ success: true })
  },
)
