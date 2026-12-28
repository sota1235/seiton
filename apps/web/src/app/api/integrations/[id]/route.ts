import { NextResponse } from 'next/server'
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
  updateManagedCredentialConfigUrl,
  releaseManagedInventoryInTx,
  findActiveScanLog,
  endIssueLinksForIntegrationInTx,
} from '@seiton/db'
import { SCAN_ACTIVE_WINDOW_MINUTES } from '@seiton/queue'
import { ISSUE_INTEGRATION_TYPE, onepasswordServiceAccountsUrl, supportsOwnerLabels } from '@seiton/shared'
import { deleteCredential } from '@seiton/credentials-db'
import { readGitHubIssuesCredential } from '@seiton/credentials-db/reader'
import { disableTenantServiceAccountIfUnused } from '@/lib/gcp-tenant-provisioning'
import { isKeylessAnthropicConfig } from '@/lib/managed-inventory'
import { withAuth } from '@/lib/api-auth'
import { readJsonBody } from '@/lib/api-route'
import { integrationErrorResponse } from '@/lib/integration-errors'
import { issueErrorResponse } from '@/lib/issue-errors'
import { verifyIssueIntegration } from '@/lib/issue-integration'
import { idSchema } from '@/lib/schemas'
import { secretInputResponse } from '@/lib/secret-input'
import {
  AWS_CONFIG_ERROR,
  OWNER_LABEL_CONFIG_ERROR,
  awsIntegrationConfigSchema,
  integrationDisplayNameSchema,
  normalizeOnePasswordIntegrationConfig,
  ownerLabelConfigSchema,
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
export const PATCH = withAuth(
  {
    sessionOnly: true,
    permission: ['integration', 'update'],
    params: paramsSchema,
    mapError: (err) => integrationErrorResponse(err) ?? issueErrorResponse(err),
  },
  async ({ organizationId, actor, params, req }) => {
    // body の検証失敗は flatten ではなく固定メッセージで返すため手書きで検証する
    const json = await readJsonBody(req)
    if (json instanceof NextResponse) return json
    const bodyParsed = patchBodySchema.safeParse(json)
    if (!bodyParsed.success) {
      return NextResponse.json({ error: '表示名は 1〜200 文字で入力してください' }, { status: 400 })
    }
    const body = bodyParsed.data
    const rejected = secretInputResponse(body)
    if (rejected) return rejected

    // 型ごとに config を検証する。対応していない型では config の変更を受け付けない
    // （任意のキーを保存できると一覧 API から見える config に秘密情報を書き込めてしまう）
    let validatedConfig: Record<string, unknown> | null = null
    if (body.config) {
      const current = await db.query.integrations.findFirst({
        columns: { type: true, config: true },
        where: and(eq(integrations.id, params.id), eq(integrations.organizationId, organizationId)),
      })
      if (!current) {
        return NextResponse.json({ error: 'Not found' }, { status: 404 })
      }
      if ('teamLabelKey' in body.config || 'adminLabelKey' in body.config) {
        // 接続先の設定とは別のダイアログから、2 つのキーだけをまとめて送る
        if (!supportsOwnerLabels(current.type)) {
          return NextResponse.json(
            { error: `インテグレーション種別（${current.type}）は、ラベルからの自動設定に対応していません。` },
            { status: 400 },
          )
        }
        const labelsParsed = ownerLabelConfigSchema.safeParse(body.config)
        if (!labelsParsed.success) {
          return NextResponse.json({ error: OWNER_LABEL_CONFIG_ERROR }, { status: 400 })
        }
        validatedConfig = labelsParsed.data
      } else if (current.type === 'aws') {
        const awsParsed = awsIntegrationConfigSchema.safeParse(body.config)
        if (!awsParsed.success) {
          return NextResponse.json(
            { error: AWS_CONFIG_ERROR },
            { status: 400 },
          )
        }
        validatedConfig = awsParsed.data
      } else if (current.type === 'onepassword') {
        // 部分更新でも省略したフィールドが暗黙にリセットされないよう、現在の config に
        // リクエストの内容を重ねてから正規化する（空文字の明示送信はクリアとして扱われる）
        const opParsed = normalizeOnePasswordIntegrationConfig({
          ...((current.config ?? {}) as Record<string, unknown>),
          ...body.config,
        })
        if (!opParsed.ok) {
          return NextResponse.json({ error: opParsed.error }, { status: 400 })
        }
        validatedConfig = opParsed.config
      } else if (current.type === ISSUE_INTEGRATION_TYPE) {
        const checked = await verifyIssueIntegration(
          await readGitHubIssuesCredential(params.id, organizationId),
          body.config['issueRepository'],
        )
        if (!checked.ok) {
          return NextResponse.json({ error: checked.error }, { status: 400 })
        }
        validatedConfig = { issueRepository: checked.repository }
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
        integrationId: params.id,
        organizationId,
        config: validatedConfig,
        actor,
      })

      // 1Password の管理 Credential（セルフインベントリ）の config_url はアカウント URL
      // 由来のため、config 変更に追随させる（認証情報の再保存を経由しない唯一の変更経路）。
      // config の更新自体は完了しているので、失敗しても 5xx にしない
      if (typeof validatedConfig['onepasswordAccountUrl'] !== 'undefined') {
        try {
          const accountUrl = validatedConfig['onepasswordAccountUrl']
          await updateManagedCredentialConfigUrl({
            integrationId: params.id,
            organizationId,
            configUrl:
              typeof accountUrl === 'string' && accountUrl !== ''
                ? onepasswordServiceAccountsUrl(accountUrl)
                : null,
          })
        } catch (err) {
          console.error('[integrations] 管理 Credential の config_url 更新に失敗しました', err)
        }
      }
    }

    if (body.displayName !== undefined) {
      updated = await renameIntegration({
        integrationId: params.id,
        organizationId,
        displayName: body.displayName,
        actor,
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
  },
)

export const DELETE = withAuth(
  { sessionOnly: true, permission: ['integration', 'delete'], params: paramsSchema },
  async ({ organizationId, actor, params, req }) => {
    const { id } = params

    const deleteAssociatedData = req.nextUrl.searchParams.get('deleteAssociatedData') === 'true'

    // 以降は関連テーブルを integration の ID で削除・更新するため、先に自組織の接続か確かめる
    const owned = await db.query.integrations.findFirst({
      columns: { id: true },
      where: and(eq(integrations.id, id), eq(integrations.organizationId, organizationId)),
    })
    if (!owned) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }

    // スキャン中の切断は拒否する。worker が scan_logs / identity_locations に書き込んでいる最中に
    // 接続を消すと FK エラーや切断済み接続への検出データの追加が起きるため。
    // 「進行中」の判定はスキャン投入時の二重実行防止（requestScan）と同じ窓を使い、
    // worker のクラッシュで残留した queued / running が切断を永久に塞がないようにする
    const activeScan = await findActiveScanLog(id, organizationId, SCAN_ACTIVE_WINDOW_MINUTES)
    if (activeScan) {
      return NextResponse.json(
        { error: 'スキャンの実行中は切断できません。完了後にやり直してください' },
        { status: 409 },
      )
    }

    const deleted = await db.transaction(async (tx) => {
      // セルフインベントリの管理レコードを先に解除する（managed_integration_id の FK 制約のため、
      // integrations 行の削除より前に実行する。deleteAssociatedData 時は管理 Credential も削除。
      // spec-integration-credential-self-management.md §5.4）
      await releaseManagedInventoryInTx(tx, {
        integrationId: id,
        organizationId,
        deleteCredential: deleteAssociatedData,
        actor,
      })

      // 対象の identity_locations ID を取得
      const locations = await tx
        .select({ id: identityLocations.id })
        .from(identityLocations)
        .where(and(
          eq(identityLocations.integrationId, id),
          eq(identityLocations.organizationId, organizationId),
        ))
      const locationIds = locations.map((l) => l.id)

      if (deleteAssociatedData) {
        // 削除候補の Credential:
        // - このインテグレーションの Location にリンクされているもの
        // - このインテグレーションが発行元同期している（source_integration_id）もの。
        //   IAM アクセスキー等は Location を持たないため、リンク経由では拾えない
        const [links, sourced] = await Promise.all([
          locationIds.length > 0
            ? tx
                .select({ credentialId: nhiLinks.credentialId })
                .from(nhiLinks)
                .where(inArray(nhiLinks.locationId, locationIds))
            : Promise.resolve([] as { credentialId: string }[]),
          tx
            .select({ credentialId: identityCredentials.id })
            .from(identityCredentials)
            .where(and(
              eq(identityCredentials.sourceIntegrationId, id),
              eq(identityCredentials.organizationId, organizationId),
            )),
        ])
        const candidateIds = [...new Set([...links, ...sourced].map((l) => l.credentialId))]

        // 「このインテグレーションのスキャンが検出したデータ」だけを削除する
        // （切断ダイアログの文言「スキャンで検出された Location / Credential も削除する」）。
        // 以下はサービス層のロック・他データの参照を迂回して消してしまうため除外する:
        // - スキャナ以外が登録した Credential（enrichment_source が scanner でない手動登録等。
        //   1Password のようにスキャンが Credential を作らない連携では、Location にリンク
        //   された Credential はすべて手動登録のため、この条件がないと全て消えてしまう）
        // - 他のインテグレーションの管理 Credential（自分の分は releaseManagedInventoryInTx が
        //   処理済みのため、この時点で managed_integration_id が残っている行は他所有）
        // - このインテグレーション以外の Location にもリンクされている Credential
        //   （キーが他所にも設置されている事実ごと消えてしまう）
        let credentialIds: string[] = []
        if (candidateIds.length > 0) {
          const [scannerRows, managedRows, externalLinks] = await Promise.all([
            tx
              .select({ id: identityCredentials.id })
              .from(identityCredentials)
              .where(and(
                inArray(identityCredentials.id, candidateIds),
                eq(identityCredentials.enrichmentSource, 'scanner'),
              )),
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
                ...(locationIds.length > 0 ? [notInArray(nhiLinks.locationId, locationIds)] : []),
              )),
          ])
          const scannerCreated = new Set(scannerRows.map((r) => r.id))
          const excluded = new Set([
            ...managedRows.map((r) => r.id),
            ...externalLinks.map((l) => l.credentialId),
          ])
          credentialIds = candidateIds.filter((id) => scannerCreated.has(id) && !excluded.has(id))
        }

        // FK 順に削除: credential_admins → note_credentials → location_admins → nhi_links → identity_credentials → identity_locations
        if (credentialIds.length > 0) {
          await tx.delete(credentialAdmins).where(inArray(credentialAdmins.credentialId, credentialIds))
          // ノートに紐付いた Credential は note_credentials の FK が残ると削除できない
          await tx.delete(noteCredentials).where(inArray(noteCredentials.credentialId, credentialIds))
          // 削除対象がリンクされている nhi_links（他インテグレーションの Location 側は除外済みなので、
          // ここで消えるのは自分の Location 側のみ）
          await tx.delete(nhiLinks).where(inArray(nhiLinks.credentialId, credentialIds))
        }
        if (locationIds.length > 0) {
          await tx.delete(locationAdmins).where(inArray(locationAdmins.locationId, locationIds))
          await tx.delete(nhiLinks).where(inArray(nhiLinks.locationId, locationIds))
        }
        if (credentialIds.length > 0) {
          await tx.delete(identityCredentials).where(inArray(identityCredentials.id, credentialIds))
        }
        await tx.delete(identityLocations).where(and(
          eq(identityLocations.integrationId, id),
          eq(identityLocations.organizationId, organizationId),
        ))

        // 除外により残った Credential（手動登録・他所にも設置されているもの等）は、
        // source_integration_id の FK が integrations 行の削除を妨げるため同期元を外す。
        // 発行元同期の対象外（手動管理と同じ扱い）に戻る
        await tx
          .update(identityCredentials)
          .set({ sourceIntegrationId: null, updatedAt: new Date() })
          .where(and(
            eq(identityCredentials.sourceIntegrationId, id),
            eq(identityCredentials.organizationId, organizationId),
          ))
      }
      // 関連データ保持の場合は Location・nhi_links・管理者・Credential の同期元を変更しない
      // （spec-inventory-lifecycle.md §8。要対応「切断済み連携由来」として表示され、
      // 掃除やアーカイブの判断は利用者に委ねる）

      if (deleteAssociatedData) {
        // 完全削除: スキャン履歴ごと行を消す（サービス解約・作り直し用のエスケープハッチ）
        await tx.delete(scanLogs).where(and(
          eq(scanLogs.integrationId, id),
          eq(scanLogs.organizationId, organizationId),
        ))
        const [row] = await tx
          .delete(integrations)
          .where(and(eq(integrations.id, id), eq(integrations.organizationId, organizationId)))
          .returning()
        return row
      }

      // データ保持: 行を disconnected にして接続履歴として残す（Location の FK も維持される。
      // スキャン履歴もトラブルシュート用に残す）
      const [row] = await tx
        .update(integrations)
        .set({ status: 'disconnected', updatedAt: new Date() })
        .where(and(eq(integrations.id, id), eq(integrations.organizationId, organizationId)))
        .returning()
      // GitHub の Issue はそのまま残る。つなぎ直しても引き継がない（spec-issue-tracker.md §3）
      if (row?.type === ISSUE_INTEGRATION_TYPE) {
        await endIssueLinksForIntegrationInTx(tx, { organizationId, integrationId: id, actor })
      }
      return row
    })

    if (!deleted) {
      return NextResponse.json({ error: 'Not found' }, { status: 404 })
    }

    // credentials DB からも削除（別 DB なのでトランザクション外）
    await deleteCredential(id, organizationId)

    // キーレス連携のテナント SA は、それを使う接続（Google Cloud と、キーレスの Anthropic）が
    // 組織に 0 件になったときだけ無効化する（残っていれば使い続けるため触らない）。
    // 削除ではなく無効化なのは、SA を削除すると 30 日間は同名で再作成できず、
    // 誤って切断した場合に再接続できなくなるため（docs/specs/spec-gcp-keyless.md §7）
    if (deleted.type === 'gcp' || isKeylessAnthropicConfig(deleted.type, deleted.config)) {
      await disableTenantServiceAccountIfUnused(organizationId, id)
    }

    return new NextResponse(null, { status: 204 })
  },
)
