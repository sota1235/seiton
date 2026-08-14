import { NextResponse } from 'next/server'
import { applyCredentialSync, ExtensionSyncError } from '@seiton/db'
import { withExtensionAuth } from '@/lib/extension-auth'
import { requirePermission } from '@/lib/api-authz'
import { extensionSyncErrorResponse } from '../errors'
import { syncApplySchema } from '../schemas'

/** ユーザーが承認した同期候補を書き込む */
export const POST = withExtensionAuth(async (req, _ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'create')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const body = await req.json()
  const parsed = syncApplySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  try {
    const result = await applyCredentialSync({
      organizationId,
      actorId: userId,
      servicePresetName: parsed.data.servicePresetName,
      source: parsed.data.source,
      adapterVersion: parsed.data.adapterVersion,
      candidates: parsed.data.candidates,
      approvedExternalIds: parsed.data.approvedExternalIds,
    })
    return NextResponse.json({ result })
  } catch (err) {
    if (err instanceof ExtensionSyncError) {
      return extensionSyncErrorResponse(err)
    }
    throw err
  }
})
