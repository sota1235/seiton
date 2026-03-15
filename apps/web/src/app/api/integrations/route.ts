import { type NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { z } from 'zod'
import { db, integrations, autoActivateForIntegration } from '@seiton/db'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'

const createIntegrationSchema = z.object({
  type: z.string().min(1).max(50),
  displayName: z.string().min(1).max(200),
  config: z.record(z.unknown()),
})

export const GET = withAuth(async (_req, _ctx, { organizationId }) => {
  const items = await db.query.integrations.findMany({
    where: eq(integrations.organizationId, organizationId),
    orderBy: (t, { desc }) => [desc(t.createdAt)],
  })
  return NextResponse.json({ integrations: items })
})

export const POST = withAuth(async (req: NextRequest, _ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'integration', 'create')
  if (forbidden) return forbidden

  const { organizationId } = authCtx
  const parsed = createIntegrationSchema.safeParse(await req.json())
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 })
  }

  const { type, displayName, config } = parsed.data

  const [created] = await db
    .insert(integrations)
    .values({
      id: createId(),
      organizationId,
      type,
      displayName,
      config,
      status: 'active',
    })
    .returning()

  // インテグレーションに対応するプリセットサービスを自動有効化
  await autoActivateForIntegration(organizationId, type, {
    actorType: 'user',
    actorId: authCtx.userId,
  })

  return NextResponse.json({ integration: created }, { status: 201 })
})
