import { NextResponse } from 'next/server'
import { z } from 'zod'
import { findLeakKeyType, getLeak } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { idSchema } from '@/lib/schemas'

/** 漏洩したキー 1 つと、見つかった場所（docs/specs/spec-leak-matching.md §5） */
export const GET = withAuth({ params: z.object({ leakId: idSchema }) }, async ({ organizationId, params }) => {
  const leak = await getLeak(organizationId, params.leakId)
  if (!leak) return NextResponse.json({ error: 'Not Found' }, { status: 404 })
  // Credential の登録フォームの初期値に使う
  const registration = leak.credentialId === null ? await findLeakKeyType(organizationId, leak) : null
  return NextResponse.json({ leak, registration })
})
