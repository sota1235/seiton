import { type NextRequest, NextResponse } from 'next/server'
import { createId } from '@paralleldrive/cuid2'
import { z } from 'zod'
import { db, integrations } from '@seiton/db'
import { auth } from '@/lib/auth'

const callbackQuerySchema = z.object({
  installation_id: z.string().regex(/^\d+$/).transform(Number),
  setup_action: z.literal('install'),
  org: z.string().optional(),
})

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.organizationId) {
    return NextResponse.redirect(new URL('/login', req.url))
  }

  const parsed = callbackQuerySchema.safeParse(
    Object.fromEntries(req.nextUrl.searchParams),
  )
  if (!parsed.success) {
    return NextResponse.redirect(new URL('/integrations?error=invalid_callback', req.url))
  }

  const { installation_id: installationId, org } = parsed.data
  const orgName = org ?? `installation-${installationId}`

  await db.insert(integrations).values({
    id: createId(),
    organizationId: session.user.organizationId,
    type: 'github',
    displayName: `${orgName} (GitHub)`,
    config: { installationId, orgName },
    status: 'active',
  })

  return NextResponse.redirect(new URL('/integrations?connected=github', req.url))
}
