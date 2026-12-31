import { NextResponse } from 'next/server'
import { applyCredentialSync, ExtensionSyncError } from '@seiton/db'
import { withExtensionAuth } from '@/lib/extension-auth'
import { requirePermission } from '@/lib/api-authz'
import { readJsonBody } from '@/lib/api-route'
import { secretInputResponse } from '@/lib/secret-input'
import { extensionSyncErrorResponse } from '../errors'
import { syncApplySchema } from '../schemas'
import { foreignSourceResponse } from '../source'

/** ユーザーが承認した同期候補を書き込む */
export const POST = withExtensionAuth(async (req, _ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'inventory', 'create')
  if (forbidden) return forbidden

  const { organizationId, actor } = authCtx
  const body = await readJsonBody(req)
  const secretDetected = secretInputResponse(body)
  if (secretDetected) return secretDetected

  const parsed = syncApplySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }
  const foreignSource = foreignSourceResponse(parsed.data.source, authCtx.userId)
  if (foreignSource) return foreignSource

  try {
    const result = await applyCredentialSync({
      organizationId,
      actor,
      servicePresetName: parsed.data.servicePresetName,
      source: parsed.data.source,
      adapterVersion: parsed.data.adapterVersion,
      candidates: parsed.data.candidates,
      approvedExternalIds: parsed.data.approvedExternalIds,
      partial: parsed.data.partial,
      detailPage: parsed.data.detailPage,
    })
    return NextResponse.json({ result })
  } catch (err) {
    if (err instanceof ExtensionSyncError) {
      return extensionSyncErrorResponse(err)
    }
    throw err
  }
})
