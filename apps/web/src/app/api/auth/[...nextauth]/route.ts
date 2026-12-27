import type { NextRequest } from 'next/server'
import { handlers } from '@/lib/auth'
import { isDemoMode } from '@/lib/demo-mode'

// proxy.ts の対象外のパスなので、デモモードで使えなくする判定はここで行う
export function GET(req: NextRequest) {
  return isDemoMode() ? new Response(null, { status: 404 }) : handlers.GET(req)
}

export function POST(req: NextRequest) {
  return isDemoMode() ? new Response(null, { status: 404 }) : handlers.POST(req)
}
