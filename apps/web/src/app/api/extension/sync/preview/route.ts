import { NextResponse } from 'next/server'
import { previewCredentialSync, ExtensionSyncError } from '@seiton/db'
import { withExtensionAuth } from '@/lib/extension-auth'
import { readJsonBody } from '@/lib/api-route'
import { secretInputResponse } from '@/lib/secret-input'
import { extensionSyncErrorResponse } from '../errors'
import { syncPreviewSchema } from '../schemas'
import { foreignSourceResponse } from '../source'

/**
 * 同期候補と既存データの差分計算（読み取り専用）。
 * 拡張の popup がこの結果をプレビュー表示し、ユーザーが承認した候補のみ
 * apply に送る（半自動同期の human-in-the-loop）
 */
export const POST = withExtensionAuth(async (req, _ctx, { organizationId, userId }) => {
  const body = await readJsonBody(req)
  const secretDetected = secretInputResponse(body)
  if (secretDetected) return secretDetected

  const parsed = syncPreviewSchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }
  const foreignSource = foreignSourceResponse(parsed.data.source, userId)
  if (foreignSource) return foreignSource

  try {
    const result = await previewCredentialSync({
      organizationId,
      servicePresetName: parsed.data.servicePresetName,
      source: parsed.data.source,
      candidates: parsed.data.candidates,
      partial: parsed.data.partial,
      detailPage: parsed.data.detailPage,
    })
    return NextResponse.json(result)
  } catch (err) {
    if (err instanceof ExtensionSyncError) {
      return extensionSyncErrorResponse(err)
    }
    throw err
  }
})
