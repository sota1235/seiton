import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import {
  db,
  integrations,
  disconnectIntegration,
  renameIntegration,
  updateIntegrationConfig,
  updateManagedCredentialConfigUrl,
  findActiveScanLog,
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
  {
    sessionOnly: true,
    permission: ['integration', 'delete'],
    params: paramsSchema,
    mapError: integrationErrorResponse,
  },
  async ({ organizationId, actor, params, req }) => {
    const { id } = params

    const deleteAssociatedData = req.nextUrl.searchParams.get('deleteAssociatedData') === 'true'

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

    const disconnected = await disconnectIntegration({
      integrationId: id,
      organizationId,
      deleteAssociatedData,
      actor,
    })

    // credentials DB からも削除（別 DB なのでトランザクション外）
    await deleteCredential(id, organizationId)

    // キーレス連携のテナント SA は、それを使う接続（Google Cloud と、キーレスの Anthropic）が
    // 組織に 0 件になったときだけ無効化する（残っていれば使い続けるため触らない）。
    // 削除ではなく無効化なのは、SA を削除すると 30 日間は同名で再作成できず、
    // 誤って切断した場合に再接続できなくなるため（docs/specs/spec-gcp-keyless.md §7）
    if (disconnected.type === 'gcp' || isKeylessAnthropicConfig(disconnected.type, disconnected.config)) {
      await disableTenantServiceAccountIfUnused(organizationId, id)
    }

    return new NextResponse(null, { status: 204 })
  },
)
