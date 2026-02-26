import { type NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { db, integrations } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'

export const GET = withAuth(async (_req, _ctx, { organizationId }) => {
  const items = await db.query.integrations.findMany({
    where: eq(integrations.organizationId, organizationId),
    orderBy: (t, { desc }) => [desc(t.createdAt)],
  })
  return NextResponse.json({ integrations: items })
})

export const POST = withAuth(async (req: NextRequest, _ctx, { organizationId }) => {
  const body = await req.json() as { type: string; displayName: string; config: Record<string, unknown> }

  if (!body.type || !body.displayName || !body.config) {
    return NextResponse.json({ error: 'type, displayName, config are required' }, { status: 400 })
  }

  const [created] = await db
    .insert(integrations)
    .values({
      id: createId(),
      organizationId,
      type: body.type,
      displayName: body.displayName,
      config: body.config,
      status: 'active',
    })
    .returning()

  return NextResponse.json({ integration: created }, { status: 201 })
})
