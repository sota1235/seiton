import { type NextRequest, NextResponse } from 'next/server'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { db, integrations } from '@seiton/db'
import { storeCredential, deleteCredential } from '@seiton/credentials-db'
import { hasCredential } from '@seiton/credentials-db/reader'
import { isValidServiceAccountKeyJson } from '@seiton/shared'
import { normalizeGitHubAppPrivateKey, GITHUB_PRIVATE_KEY_MAX_LENGTH } from '@seiton/shared/github-private-key'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import { idSchema } from '@/lib/schemas'

const paramsSchema = z.object({ id: idSchema })

const gcpCredentialSchema = z.object({
  type: z.literal('gcp'),
  serviceAccountKeyJson: z.string().min(1),
  organizationId: z.string().nullable(),
  projectId: z.string().nullable(),
})

const githubCredentialSchema = z.object({
  type: z.literal('github'),
  appId: z.string().min(1),
  privateKey: z.string().min(1).max(GITHUB_PRIVATE_KEY_MAX_LENGTH),
  installationId: z.number().int().positive(),
  method: z.enum(['private_key', 'kms']),
})

const credentialSchema = z.discriminatedUnion('type', [
  gcpCredentialSchema,
  githubCredentialSchema,
])

/** GET: credential 存在チェック（復号値は返さない） */
export const GET = withAuth(async (_req, ctx, authCtx) => {
  const { organizationId } = authCtx
  const parsed = paramsSchema.safeParse(await ctx.params)
  if (!parsed.success) return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  const { id } = parsed.data

  // Integration の所有確認
  const integration = await db.query.integrations.findFirst({
    columns: { id: true },
    where: and(eq(integrations.id, id), eq(integrations.organizationId, organizationId)),
  })
  if (!integration) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const exists = await hasCredential(id, organizationId)
  return NextResponse.json({ hasCredential: exists })
})

/** PUT: credential 更新（全置換） */
export const PUT = withAuth(async (req: NextRequest, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'integration', 'update')
  if (forbidden) return forbidden

  const { organizationId } = authCtx
  const parsed = paramsSchema.safeParse(await ctx.params)
  if (!parsed.success) return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  const { id } = parsed.data

  const bodyParsed = credentialSchema.safeParse(await req.json())
  if (!bodyParsed.success) {
    return NextResponse.json({ error: bodyParsed.error.flatten() }, { status: 400 })
  }

  // Integration の所有確認と type 取得
  const integration = await db.query.integrations.findFirst({
    columns: { id: true, type: true },
    where: and(eq(integrations.id, id), eq(integrations.organizationId, organizationId)),
  })
  if (!integration) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  // 別種の credential を保存すると、読み出し側（readGitHubCredential 等）が type 不一致で
  // null を返し「認証情報設定済みなのにスキャンできない」状態になるため弾く
  if (bodyParsed.data.type !== integration.type) {
    return NextResponse.json(
      { error: `インテグレーションの種別（${integration.type}）と認証情報の種別（${bodyParsed.data.type}）が一致しません。` },
      { status: 400 },
    )
  }

  if (bodyParsed.data.type === 'gcp' && !isValidServiceAccountKeyJson(bodyParsed.data.serviceAccountKeyJson)) {
    return NextResponse.json(
      { error: 'サービスアカウントキー JSON が不正です。有効な JSON で client_email と private_key が含まれている必要があります。' },
      { status: 400 },
    )
  }

  let payload = bodyParsed.data
  if (payload.type === 'github') {
    const normalizedKey = normalizeGitHubAppPrivateKey(payload.privateKey)
    if (!normalizedKey) {
      return NextResponse.json(
        { error: 'GitHub App の秘密鍵をパースできませんでした。GitHub App からダウンロードした .pem ファイルの内容をそのまま貼り付けてください。' },
        { status: 400 },
      )
    }
    payload = { ...payload, privateKey: normalizedKey }
  }

  await storeCredential({
    integrationId: id,
    organizationId,
    integrationType: integration.type,
    payload,
  })

  return NextResponse.json({ success: true })
})

/** DELETE: credential 削除 */
export const DELETE = withAuth(async (_req, ctx, authCtx) => {
  const forbidden = requirePermission(authCtx, 'integration', 'update')
  if (forbidden) return forbidden

  const { organizationId } = authCtx
  const parsed = paramsSchema.safeParse(await ctx.params)
  if (!parsed.success) return NextResponse.json({ error: 'Bad Request' }, { status: 400 })
  const { id } = parsed.data

  // Integration の所有確認
  const integration = await db.query.integrations.findFirst({
    columns: { id: true },
    where: and(eq(integrations.id, id), eq(integrations.organizationId, organizationId)),
  })
  if (!integration) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  await deleteCredential(id, organizationId)

  return new NextResponse(null, { status: 204 })
})
