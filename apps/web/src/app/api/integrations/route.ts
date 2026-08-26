import { type NextRequest, NextResponse } from 'next/server'
import { eq } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { z } from 'zod'
import { db, integrations, autoActivateForIntegration } from '@seiton/db'
import { storeCredential, extractPublicIntegrationConfig, type CredentialPayload } from '@seiton/credentials-db'
import { normalizeCredentialInput } from '@/lib/credential-normalization'
import { resolveGCPTenantServiceAccountEmail } from '@/lib/gcp-credential-input'
import { withAuth } from '@/lib/api-auth'
import { requirePermission } from '@/lib/api-authz'
import {
  awsIntegrationConfigSchema,
  credentialSchema,
  integrationConfigSchema,
  integrationDisplayNameSchema,
  normalizeOnePasswordIntegrationConfig,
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
  const credentialInput = parsed.data.credential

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

  // 1Password は同期タグ（既定: seiton）とアカウント URL（任意）を非秘密の config として
  // 受け取り、正規化して保存する（spec-integration-1password.md §5.2）
  if (type === 'onepassword') {
    const opParsed = normalizeOnePasswordIntegrationConfig(config)
    if (!opParsed.ok) {
      return NextResponse.json({ error: opParsed.error }, { status: 400 })
    }
    config = { ...config, ...opParsed.config }
  }

  // 別種の credential を保存すると、読み出し側が type 不一致で null を返し
  // 「認証情報設定済みなのにスキャンできない」状態になるため弾く
  if (credentialInput && credentialInput.type !== type) {
    return NextResponse.json(
      { error: `インテグレーションの種別（${type}）と認証情報の種別（${credentialInput.type}）が一致しません。` },
      { status: 400 },
    )
  }

  let credential: CredentialPayload | undefined
  if (credentialInput) {
    // キーレス方式のテナント SA はセッションの組織から解決する（入力では受け取らない）
    const tenantSA = await resolveGCPTenantServiceAccountEmail(credentialInput, organizationId)
    if (!tenantSA.ok) {
      return NextResponse.json({ error: tenantSA.error }, { status: tenantSA.status })
    }

    const normalized = normalizeCredentialInput(credentialInput, {
      ...(tenantSA.email ? { gcpTenantServiceAccountEmail: tenantSA.email } : {}),
    })
    if (!normalized.ok) {
      return NextResponse.json({ error: normalized.error }, { status: 400 })
    }
    credential = normalized.credential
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
        integrationConfig: mergedConfig,
        userId: authCtx.userId,
      })
    } catch (err) {
      console.error('[integrations] 管理レコードの自動生成に失敗しました', err)
    }
  }

  return NextResponse.json({ integration: created }, { status: 201 })
})
