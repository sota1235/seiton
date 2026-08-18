import { type NextRequest, NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import {
  db,
  integrations,
  recordIntegrationCredentialUpdate,
  recordIntegrationCredentialDeletion,
  releaseManagedInventory,
} from '@seiton/db'
import {
  storeCredential,
  deleteCredential,
  extractPublicIntegrationConfig,
} from '@seiton/credentials-db'
import { hasCredential } from '@seiton/credentials-db/reader'
import { normalizeServiceAccountKeyJson } from '@seiton/shared/gcp-service-account-key'
import { serviceAccountKeyErrorMessage } from '@/lib/gcp-credential-error'
import { normalizeGitHubAppPrivateKey } from '@seiton/shared/github-private-key'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { idSchema } from '@/lib/schemas'
import { credentialSchema } from '@/lib/integration-schemas'
import { syncManagedInventoryForIntegration } from '@/lib/managed-inventory'

const paramsSchema = z.object({ id: idSchema })

/**
 * GET: credential の「設定済みかどうか」だけを返す。
 *
 * 保存済みの認証情報を読み出す API は意図的に存在しない。復号値を参照できるのは
 * スキャン実行時の scanner job のみで、Web の如何なるルートからも返さない。
 * 上書き時もフォームには既存値を出さず、常に全項目を入力し直させる。
 */
export const GET = withAuth(async (_req, ctx, authCtx) => {
  const { organizationId } = authCtx
  const parsed = paramsSchema.safeParse(await ctx.params)
  if (!parsed.success) return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  const { id } = parsed.data

  // Integration の所有確認
  const integration = await db.query.integrations.findFirst({
    columns: { id: true },
    where: and(eq(integrations.id, id), eq(integrations.organizationId, organizationId)),
  })
  if (!integration) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const exists = await hasCredential(id, organizationId)
  return NextResponse.json({ hasCredential: exists })
})

/** PUT: credential 更新（全置換）。既存の認証情報は上書きされる */
export const PUT = withAuth(async (req: NextRequest, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'integration', 'update')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsed = paramsSchema.safeParse(await ctx.params)
  if (!parsed.success) return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  const { id } = parsed.data

  const bodyParsed = credentialSchema.safeParse(await req.json())
  if (!bodyParsed.success) {
    return NextResponse.json({ error: bodyParsed.error.flatten() }, { status: 400 })
  }

  // Integration の所有確認と type 取得
  const integration = await db.query.integrations.findFirst({
    columns: { id: true, type: true, displayName: true },
    where: and(eq(integrations.id, id), eq(integrations.organizationId, organizationId)),
  })
  if (!integration) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  // 別種の credential を保存すると、読み出し側（readGitHubCredential 等）が type 不一致で
  // null を返し「認証情報設定済みなのにスキャンできない」状態になるため弾く
  if (bodyParsed.data.type !== integration.type) {
    return NextResponse.json(
      { error: `インテグレーションの種別（${integration.type}）と認証情報の種別（${bodyParsed.data.type}）が一致しません。` },
      { status: 400 },
    )
  }

  let payload = bodyParsed.data
  if (payload.type === 'gcp') {
    const normalized = normalizeServiceAccountKeyJson(payload.serviceAccountKeyJson)
    if (!normalized.ok) {
      return NextResponse.json({ error: serviceAccountKeyErrorMessage(normalized.error) }, { status: 400 })
    }
    payload = { ...payload, serviceAccountKeyJson: normalized.json }
  }
  if (payload.type === 'github') {
    const normalizedKey = normalizeGitHubAppPrivateKey(payload.privateKey)
    if (!normalizedKey) {
      return NextResponse.json(
        { error: 'GitHub App の秘密鍵をパースできませんでした。GitHub App からダウンロードした .pem ファイルの内容をそのまま貼り付けてください。' },
        { status: 400 },
      )
    }
    payload = { ...payload, privateKey: normalizedKey }
  }

  await storeCredential({
    integrationId: id,
    organizationId,
    integrationType: integration.type,
    payload,
  })

  // 管理レコードの同期（キーが替わっていればローテーション反映、無ければ自己修復生成。
  // spec-integration-credential-self-management.md §5.2）。認証情報の保存は完了しているため
  // 失敗しても 5xx にしない。表示用 config の更新より先に実行する（後段の失敗で
  // ローテーションの反映がスキップされないように）
  try {
    await syncManagedInventoryForIntegration({
      organizationId,
      integrationId: id,
      integrationType: integration.type,
      integrationDisplayName: integration.displayName,
      credential: payload,
      userId,
    })
  } catch (err) {
    console.error('[integrations] 管理レコードの同期に失敗しました', err)
  }

  // 表示用（非秘密）情報を新しい認証情報の内容へ更新し、監査ログを残す。
  //
  // credentials DB と主 DB は別 DB のため 1 トランザクションにまとめられない。
  // ここに到達した時点で認証情報の差し替え自体は完了しているので、後処理が
  // 失敗しても 5xx にはせず 200 + warning を返す。失敗を返すと「保存されて
  // いない」と誤認され、古い認証情報がまだ有効だと勘違いさせてしまうため。
  try {
    await recordIntegrationCredentialUpdate({
      integrationId: id,
      organizationId,
      publicConfig: extractPublicIntegrationConfig(payload),
      actorType: 'user',
      actorId: userId,
    })
  } catch (err) {
    console.error('[integrations] credential 上書き後の config 更新・監査ログ記録に失敗しました', err)
    return NextResponse.json({
      success: true,
      warning: '認証情報は保存されましたが、表示情報の更新に失敗しました。画面の表示が古いままの場合があります。',
    })
  }

  // 保存した値は返さない
  return NextResponse.json({ success: true })
})

/** DELETE: credential 削除 */
export const DELETE = withAuth(async (_req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'integration', 'update')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsed = paramsSchema.safeParse(await ctx.params)
  if (!parsed.success) return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  const { id } = parsed.data

  // Integration の所有確認
  const integration = await db.query.integrations.findFirst({
    columns: { id: true },
    where: and(eq(integrations.id, id), eq(integrations.organizationId, organizationId)),
  })
  if (!integration) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  // seiton への格納事実（管理 Location）を解消し、管理 Credential は通常化して
  // 棚卸し対象に残す（spec-integration-credential-self-management.md §5.4）。
  //
  // credentials DB からの削除より先に実行し、失敗はそのまま 5xx で返す。
  // 逆順（削除 → 解除）で解除だけが失敗すると、キーを保持していないのに
  // ロックが残り続け、この方向には自己修復パスがない。先に解除しておけば、
  // ここで成功して後段の削除が失敗しても、次回の認証情報設定時の同期で収束する
  await releaseManagedInventory({
    integrationId: id,
    organizationId,
    deleteCredential: false,
    actorType: 'user',
    actorId: userId,
  })

  await deleteCredential(id, organizationId)

  // PUT と同じ理由で、削除完了後の監査ログ記録の失敗は 5xx にしない
  try {
    await recordIntegrationCredentialDeletion({
      integrationId: id,
      organizationId,
      actorType: 'user',
      actorId: userId,
    })
  } catch (err) {
    console.error('[integrations] credential 削除の監査ログ記録に失敗しました', err)
  }

  return new NextResponse(null, { status: 204 })
})
