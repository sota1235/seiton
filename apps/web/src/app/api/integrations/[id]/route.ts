import { type NextRequest, NextResponse } from 'next/server'
import { and, eq, inArray, isNotNull, notInArray } from 'drizzle-orm'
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
  noteCredentials,
  renameIntegration,
  updateIntegrationConfig,
  releaseManagedInventoryInTx,
  IntegrationServiceError,
} from '@seiton/db'
import { deleteCredential } from '@seiton/credentials-db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { idSchema } from '@/lib/schemas'
import {
  awsIntegrationConfigSchema,
  integrationDisplayNameSchema,
  normalizeOnePasswordIntegrationConfig,
} from '@/lib/integration-schemas'

const paramsSchema = z.object({ id: idSchema })

/**
 * 表示名と、非秘密の接続設定の変更を受け付ける。
 * strict にすることで credential などの想定外フィールドを取りこぼさず 400 にする
 * （認証情報の更新は PUT /api/integrations/[id]/credential のみ）
 *
 * config は AWS のようにキーを預からない連携で唯一の設定変更手段になる。
 * 値は type ごとのスキーマで検証してから保存する
 */
const patchBodySchema = z
  .object({
    displayName: integrationDisplayNameSchema.optional(),
    config: z.record(z.string(), z.unknown()).optional(),
  })
  .strict()
  .refine((body) => body.displayName !== undefined || body.config !== undefined, {
    message: '変更する項目を指定してください',
  })

/** PATCH: 表示名 / 接続設定の変更 */
export const PATCH = withAuth(async (req: NextRequest, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'integration', 'update')
  if (forbidden) return forbidden

  const { organizationId, userId } = authCtx
  const parsed = paramsSchema.safeParse(await ctx.params)
  if (!parsed.success) return NextResponse.json({ error: 'Bad Request' }, { status: 400 })

  const bodyParsed = patchBodySchema.safeParse(await req.json())
  if (!bodyParsed.success) {
    return NextResponse.json({ error: '表示名は 1〜200 文字で入力してください' }, { status: 400 })
  }

  try {
    // 型ごとに config を検証する。対応していない型では config の変更を受け付けない
    // （任意のキーを保存できると一覧 API から見える config に秘密情報を書き込めてしまう）
    let validatedConfig: Record<string, unknown> | null = null
    if (bodyParsed.data.config) {
      const current = await db.query.integrations.findFirst({
        columns: { type: true },
        where: and(eq(integrations.id, parsed.data.id), eq(integrations.organizationId, organizationId)),
      })
      if (!current) {
        return NextResponse.json({ error: 'Not found' }, { status: 404 })
      }
      if (current.type === 'aws') {
        const awsParsed = awsIntegrationConfigSchema.safeParse(bodyParsed.data.config)
        if (!awsParsed.success) {
          return NextResponse.json(
            { error: 'AWS の接続設定が不正です。IAM ロール ARN（arn:aws:iam::<アカウントID>:role/<ロール名>）とリージョン（例: ap-northeast-1）を入力してください。' },
            { status: 400 },
          )
        }
        validatedConfig = awsParsed.data
      } else if (current.type === 'onepassword') {
        const opParsed = normalizeOnePasswordIntegrationConfig(bodyParsed.data.config)
        if (!opParsed.ok) {
          return NextResponse.json({ error: opParsed.error }, { status: 400 })
        }
        validatedConfig = opParsed.config
      } else {
        return NextResponse.json(
          { error: `インテグレーション種別（${current.type}）は接続設定の変更に対応していません。` },
          { status: 400 },
        )
      }
    }

    // スキーマの refine で少なくとも一方は必ず指定されるため、updated は必ず代入される。
    // サービス層が対象行を返し、存在しなければ NOT_FOUND を投げるので事前取得はしない
    let updated
    if (validatedConfig) {
      updated = await updateIntegrationConfig({
        integrationId: parsed.data.id,
        organizationId,
        config: validatedConfig,
        actorType: 'user',
        actorId: userId,
      })
    }

    if (bodyParsed.data.displayName !== undefined) {
      updated = await renameIntegration({
        integrationId: parsed.data.id,
        organizationId,
        displayName: bodyParsed.data.displayName,
        actorType: 'user',
        actorId: userId,
      })
    }

    if (!updated) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }

    // credential は別 DB にあり、この行には含まれない
    return NextResponse.json({
      integration: {
        id: updated.id,
        displayName: updated.displayName,
        type: updated.type,
        status: updated.status,
        updatedAt: updated.updatedAt,
      },
    })
  } catch (err) {
    if (err instanceof IntegrationServiceError && err.code === 'NOT_FOUND') {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }
    throw err
  }
})

export const DELETE = withAuth(async (req: NextRequest, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'integration', 'delete')
  if (forbidden) return forbidden

  const { organizationId } = authCtx
  const parsed = paramsSchema.safeParse(await ctx.params)
  if (!parsed.success) return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  const { id } = parsed.data

  const deleteAssociatedData = req.nextUrl.searchParams.get('deleteAssociatedData') === 'true'

  const deleted = await db.transaction(async (tx) => {
    // セルフインベントリの管理レコードを先に解除する（managed_integration_id の FK 制約のため、
    // integrations 行の削除より前に実行する。deleteAssociatedData 時は管理 Credential も削除。
    // spec-integration-credential-self-management.md §5.4）
    await releaseManagedInventoryInTx(tx, {
      integrationId: id,
      organizationId,
      deleteCredential: deleteAssociatedData,
      actorType: 'user',
      actorId: authCtx.userId,
    })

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
        const candidateIds = [...new Set(links.map((l) => l.credentialId))]

        // 「このインテグレーション経由でのみ検出されたデータ」だけを削除する。
        // 以下はサービス層のロック・他データの参照を迂回して消してしまうため除外する:
        // - 他のインテグレーションの管理 Credential（自分の分は releaseManagedInventoryInTx が
        //   処理済みのため、この時点で managed_integration_id が残っている行は他所有）
        // - このインテグレーション以外の Location にもリンクされている Credential
        //   （キーが他所にも設置されている事実ごと消えてしまう）
        let credentialIds: string[] = []
        if (candidateIds.length > 0) {
          const [managedRows, externalLinks] = await Promise.all([
            tx
              .select({ id: identityCredentials.id })
              .from(identityCredentials)
              .where(and(
                inArray(identityCredentials.id, candidateIds),
                isNotNull(identityCredentials.managedIntegrationId),
              )),
            tx
              .select({ credentialId: nhiLinks.credentialId })
              .from(nhiLinks)
              .where(and(
                inArray(nhiLinks.credentialId, candidateIds),
                notInArray(nhiLinks.locationId, locationIds),
              )),
          ])
          const excluded = new Set([
            ...managedRows.map((r) => r.id),
            ...externalLinks.map((l) => l.credentialId),
          ])
          credentialIds = candidateIds.filter((id) => !excluded.has(id))
        }

        // FK 順に削除: credential_admins → note_credentials → location_admins → nhi_links → identity_credentials → identity_locations
        if (credentialIds.length > 0) {
          await tx.delete(credentialAdmins).where(inArray(credentialAdmins.credentialId, credentialIds))
          // ノートに紐付いた Credential は note_credentials の FK が残ると削除できない
          await tx.delete(noteCredentials).where(inArray(noteCredentials.credentialId, credentialIds))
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
