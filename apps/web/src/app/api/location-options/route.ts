import { NextResponse } from 'next/server'
import { getActiveLocationServices } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

// 手動 Location 作成フォーム用: active なサービスと配下タイプの選択肢を返す
export const GET = withAuth(async (_req, _ctx, { organizationId }) => {
  const services = await getActiveLocationServices(organizationId)
  return NextResponse.json({
    services: services.map((svc) => ({
      id: svc.id,
      name: svc.name,
      isPreset: svc.isPreset,
      types: svc.types.map((t) => ({ id: t.id, name: t.name })),
    })),
  })
})
