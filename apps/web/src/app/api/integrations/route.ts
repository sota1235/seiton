import { type NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { z } from 'zod'
import { db, integrations, autoActivateForIntegration } from '@seiton/db'
import { storeCredential } from '@seiton/credentials-db'
import type { CredentialPayload } from '@seiton/credentials-db'
import { isValidServiceAccountKeyJson } from '@seiton/shared'
import { normalizeGitHubAppPrivateKey, GITHUB_PRIVATE_KEY_MAX_LENGTH } from '@seiton/shared/github-private-key'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'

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

const createIntegrationSchema = z.object({
  type: z.string().min(1).max(50),
  displayName: z.string().min(1).max(200),
  config: z.record(z.unknown()),
  credential: credentialSchema.optional(),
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
  let credential = parsed.data.credential

  // 別種の credential を保存すると、読み出し側が type 不一致で null を返し
  // 「認証情報設定済みなのにスキャンできない」状態になるため弾く
  if (credential && credential.type !== type) {
    return NextResponse.json(
      { error: `インテグレーションの種別（${type}）と認証情報の種別（${credential.type}）が一致しません。` },
      { status: 400 },
    )
  }

  if (credential?.type === 'gcp' && !isValidServiceAccountKeyJson(credential.serviceAccountKeyJson)) {
    return NextResponse.json(
      { error: 'サービスアカウントキー JSON が不正です。有効な JSON で client_email と private_key が含まれている必要があります。' },
      { status: 400 },
    )
  }

  if (credential?.type === 'github') {
    const normalizedKey = normalizeGitHubAppPrivateKey(credential.privateKey)
    if (!normalizedKey) {
      return NextResponse.json(
        { error: 'GitHub App の秘密鍵をパースできませんでした。GitHub App からダウンロードした .pem ファイルの内容をそのまま貼り付けてください。' },
        { status: 400 },
      )
    }
    credential = { ...credential, privateKey: normalizedKey }
  }

  // credential から非秘密情報を抽出して config にマージ
  let mergedConfig = config
  if (credential) {
    mergedConfig = { ...config, ...extractPublicConfig(credential) }
  }

  const [created] = await db
    .insert(integrations)
    .values({
      id: createId(),
      organizationId,
      type,
      displayName,
      config: mergedConfig,
      status: 'active',
    })
    .returning()

  // credential を暗号化して credentials DB に保存
  if (credential && created) {
    await storeCredential({
      integrationId: created.id,
      organizationId,
      integrationType: type,
      payload: credential,
    })
  }

  // インテグレーションに対応するプリセットサービス（Credential / Location）を自動有効化
  await autoActivateForIntegration(organizationId, type, {
    actorType: 'user',
    actorId: authCtx.userId,
  })

  return NextResponse.json({ integration: created }, { status: 201 })
})

function extractPublicConfig(credential: CredentialPayload): Record<string, unknown> {
  switch (credential.type) {
    case 'gcp': {
      try {
        const saKey = JSON.parse(credential.serviceAccountKeyJson) as Record<string, unknown>
        return {
          clientEmail: saKey['client_email'] ?? null,
          clientId: saKey['client_id'] ?? null,
          projectId: credential.projectId ?? saKey['project_id'] ?? null,
          gcpOrganizationId: credential.organizationId ?? null,
        }
      } catch {
        return {
          projectId: credential.projectId ?? null,
          gcpOrganizationId: credential.organizationId ?? null,
        }
      }
    }
    case 'github':
      return {
        appId: credential.appId,
        installationId: credential.installationId,
      }
  }
}
