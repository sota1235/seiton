import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getScanLogDetail } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ id: idSchema, logId: idSchema })

/**
 * スキャン 1 実行の詳細（entries 含む）。閲覧は admin のみ（docs/specs/spec-scan-logs.md）。
 */
export const GET = withAuth(
  { permission: ['integration', 'view_scan_logs'], params: paramsSchema },
  async ({ organizationId, params }) => {
    // サービス層が organization_id / integration_id でスコープするため、
    // 他組織・他インテグレーションのログは 404 になる
    const detail = await getScanLogDetail({
      organizationId,
      integrationId: params.id,
      scanLogId: params.logId,
    })

    if (!detail) {
      return NextResponse.json({ error: 'Not Found' }, { status: 404 })
    }

    return NextResponse.json(detail)
  },
)
