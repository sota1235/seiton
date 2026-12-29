import { NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, integrations } from '@seiton/db'
import { isScannableIntegrationType } from '@seiton/shared'
import { getScanQueue, requestScan } from '@seiton/queue'
import { withAuth } from '@/lib/api-auth'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ id: idSchema })

/**
 * スキャン実行 API。
 *
 * スキャンは同期実行せず、ジョブキューへの投入のみを行い 202 を返す。
 * 実行は scanner worker が担う（docs/specs/spec-scan-async-execution.md）。
 */
export const POST = withAuth(
  { permission: ['integration', 'trigger_scan'], params: paramsSchema },
  async ({ organizationId, userId, params }) => {
    const { id } = params

    const integration = await db.query.integrations.findFirst({
      where: and(
        eq(integrations.id, id),
        eq(integrations.organizationId, organizationId),
      ),
    })

    if (!integration) {
      return NextResponse.json({ error: 'Not Found' }, { status: 404 })
    }

    if (!isScannableIntegrationType(integration.type)) {
      return NextResponse.json({ error: 'このインテグレーションはスキャンに対応していません' }, { status: 400 })
    }

    // 切断済みは走らせない（走らせるとアーカイブ済み Location を復活させてしまう）
    if (integration.status === 'disconnected') {
      return NextResponse.json({ error: 'このインテグレーションは切断済みです' }, { status: 409 })
    }

    try {
      const queue = await getScanQueue()
      const result = await requestScan(queue, {
        integrationId: id,
        organizationId,
        trigger: 'manual',
        triggeredBy: userId,
      })
      if (result.status === 'already_active') {
        return NextResponse.json({ error: 'スキャンは既に実行中です' }, { status: 409 })
      }
      return NextResponse.json({ ok: true, scanLogId: result.scanLogId }, { status: 202 })
    } catch (err) {
      const message = err instanceof Error ? err.message : 'スキャンの開始に失敗しました'
      return NextResponse.json({ error: message }, { status: 500 })
    }
  },
)
