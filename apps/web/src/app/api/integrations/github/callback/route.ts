import { type NextRequest, NextResponse } from 'next/server'
import { createId } from '@paralleldrive/cuid2'
import { db, integrations } from '@seiton/db'
import { auth } from '@/lib/auth'

export async function GET(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.organizationId) {
    return NextResponse.redirect(new URL('/login', req.url))
  }

  const { searchParams } = req.nextUrl
  const installationId = searchParams.get('installation_id')
  const setupAction = searchParams.get('setup_action')

  if (!installationId || setupAction !== 'install') {
    return NextResponse.redirect(new URL('/integrations?error=invalid_callback', req.url))
  }

  const orgName = searchParams.get('org') ?? `installation-${installationId}`

  await db.insert(integrations).values({
    id: createId(),
    organizationId: session.user.organizationId,
    type: 'github',
    displayName: `${orgName} (GitHub)`,
    config: { installationId: Number(installationId), orgName },
    status: 'active',
  })

  return NextResponse.redirect(new URL('/integrations?connected=github', req.url))
}
