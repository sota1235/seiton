import { type NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { z } from 'zod'
import { db, integrations, autoActivateForIntegration } from '@seiton/db'
import { storeCredential, extractPublicIntegrationConfig } from '@seiton/credentials-db'
import { isValidServiceAccountKeyJson } from '@seiton/shared'
import { normalizeGitHubAppPrivateKey } from '@seiton/shared/github-private-key'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import {
  awsIntegrationConfigSchema,
  credentialSchema,
  integrationConfigSchema,
  integrationDisplayNameSchema,
} from '@/lib/integration-schemas'
import { syncManagedInventoryForIntegration } from '@/lib/managed-inventory'

const createIntegrationSchema = z.object({
  type: z.string().min(1).max(50),
  displayName: integrationDisplayNameSchema,
  config: integrationConfigSchema,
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

  const { type, displayName } = parsed.data
  let config: Record<string, unknown> = { ...parsed.data.config }
  let credential = parsed.data.credential

  // AWS はキーを預からず AssumeRole で連携するため、credential ではなく
  // config のロール ARN / リージョン（非秘密）が接続に必須
  if (type === 'aws') {
    const awsParsed = awsIntegrationConfigSchema.safeParse({
      roleArn: config['roleArn'],
      region: config['region'],
    })
    if (!awsParsed.success) {
      return NextResponse.json(
        { error: 'AWS の接続設定が不正です。IAM ロール ARN（arn:aws:iam::<アカウントID>:role/<ロール名>）とリージョン（例: ap-northeast-1）を入力してください。' },
        { status: 400 },
      )
    }
    config = { ...config, ...awsParsed.data }
  }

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
  // （config・抽出結果ともに許可リストのキーのみを含む）
  const mergedConfig: Record<string, unknown> = credential
    ? { ...config, ...extractPublicIntegrationConfig(credential) }
    : { ...config }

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

  // 預かった認証情報を表す管理レコード（Credential / Location / システムノート）を自動生成する
  // （spec-integration-credential-self-management.md §5.1）。接続自体は成立しているため、
  // 失敗しても 5xx にはせず、次回の認証情報上書き時の自己修復パスに任せる
  if (credential && created) {
    try {
      await syncManagedInventoryForIntegration({
        organizationId,
        integrationId: created.id,
        integrationType: type,
        integrationDisplayName: created.displayName,
        credential,
        userId: authCtx.userId,
      })
    } catch (err) {
      console.error('[integrations] 管理レコードの自動生成に失敗しました', err)
    }
  }

  return NextResponse.json({ integration: created }, { status: 201 })
})
