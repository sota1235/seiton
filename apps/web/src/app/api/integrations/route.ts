import { NextResponse } from 'next/server'
import { and, eq, ne } from 'drizzle-orm'
import { z } from 'zod'
import {
  db,
  integrations,
  autoActivateForIntegration,
  createIntegration,
  discardCreatedIntegration,
  ServiceConfigError,
  findIssueIntegration,
  isUniqueViolation,
} from '@seiton/db'
import { connectOnePassword } from '@seiton/onepassword'
import { ISSUE_INTEGRATION_TYPE } from '@seiton/shared'
import { storeCredential, extractPublicIntegrationConfig, type CredentialPayload } from '@seiton/credentials-db'
import { resolveAndNormalizeCredentialInput } from '@/lib/gcp-credential-input'
import { withAuth } from '@/lib/api-auth'
import {
  AWS_CONFIG_ERROR,
  awsIntegrationConfigSchema,
  credentialSchema,
  integrationConfigSchema,
  integrationDisplayNameSchema,
  normalizeOnePasswordIntegrationConfig,
} from '@/lib/integration-schemas'
import { issueErrorResponse } from '@/lib/issue-errors'
import { onepasswordErrorResponse } from '@/lib/onepassword-errors'
import { verifyIssueIntegration } from '@/lib/issue-integration'
import { syncManagedInventoryForIntegration } from '@/lib/managed-inventory'

const createIntegrationSchema = z.object({
  type: z.string().min(1).max(50),
  displayName: integrationDisplayNameSchema,
  config: integrationConfigSchema,
  credential: credentialSchema.optional(),
})

export const GET = withAuth(async (_req, _ctx, { organizationId }) => {
  const items = await db.query.integrations.findMany({
    // 切断済み（disconnected）の行は接続履歴として DB に残るが、一覧には出さない
    where: and(
      eq(integrations.organizationId, organizationId),
      ne(integrations.status, 'disconnected'),
    ),
    orderBy: (t, { desc }) => [desc(t.createdAt)],
  })
  return NextResponse.json({ integrations: items })
})

const issueAlreadyConnectedResponse = () =>
  NextResponse.json({ error: 'GitHub Issues はすでに接続されています。' }, { status: 409 })

export const POST = withAuth(
  {
    sessionOnly: true,
    permission: ['integration', 'create'],
    body: createIntegrationSchema,
    secretFields: ['credential'],
    mapError: (err) =>
      issueErrorResponse(err) ??
      onepasswordErrorResponse(err) ??
      // 種別ごとの一意制約は Issue 用の接続にだけある。事前の確認をすり抜けた同時の接続がここに来る
      (isUniqueViolation(err) ? issueAlreadyConnectedResponse() : null),
  },
  async ({ organizationId, actor, body }) => {
    const { type, displayName } = body
    let config: Record<string, unknown> = { ...body.config }
    const credentialInput = body.credential

    // AWS はキーを預からず AssumeRole で連携するため、credential ではなく
    // config のロール ARN / リージョン（非秘密）が接続に必須
    if (type === 'aws') {
      const awsParsed = awsIntegrationConfigSchema.safeParse({
        roleArn: config['roleArn'],
        regions: config['regions'],
      })
      if (!awsParsed.success) {
        return NextResponse.json(
          { error: AWS_CONFIG_ERROR },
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
      // キーレス方式のテナント SA の解決（セッションの組織から。入力では受け取らない）込みで正規化する
      const normalized = await resolveAndNormalizeCredentialInput(credentialInput, organizationId)
      if (!normalized.ok) {
        return NextResponse.json({ error: normalized.error }, { status: normalized.status })
      }
      credential = normalized.credential
    }

    // Issue 用の接続は 1 組織に 1 つ。権限と、リポジトリが非公開であることを保存前に GitHub で確かめる
    if (type === ISSUE_INTEGRATION_TYPE) {
      if (await findIssueIntegration(organizationId)) {
        return issueAlreadyConnectedResponse()
      }
      const checked = await verifyIssueIntegration(credential, config['issueRepository'])
      if (!checked.ok) {
        return NextResponse.json({ error: checked.error }, { status: 400 })
      }
      config = { issueRepository: checked.repository }
    }

    // 無効なトークンを保存して、スキャンが失敗するまで気づけないことを防ぐ
    if (credential?.type === 'onepassword') await connectOnePassword(credential.serviceAccountToken)

    // Anthropic の config は認証情報からだけ決める。入力を受け取ると、認証情報のない接続を
    // キーレスに見せかけられ、テナント SA を使う接続として数えてしまう
    if (type === 'anthropic') config = {}

    // credential から非秘密情報を抽出して config にマージ
    // （config・抽出結果ともに許可リストのキーのみを含む）
    const mergedConfig: Record<string, unknown> = credential
      ? { ...config, ...extractPublicIntegrationConfig(credential) }
      : { ...config }

    // インテグレーションに対応するプリセットサービス（Credential / Location）を自動有効化する。
    // 同名のカスタムサービスがあると有効化できず、スキャンも毎回失敗する。
    // 接続と認証情報だけが残らないよう、保存する前に行う
    try {
      await autoActivateForIntegration(organizationId, type, actor)
    } catch (err) {
      if (err instanceof ServiceConfigError && err.code === 'DUPLICATE') {
        return NextResponse.json(
          { error: '接続先と同じ名前のカスタムサービスがあるため、接続できません。登録済みの Credential / Location を別のサービスに変更し、Settings でカスタムサービスを削除してから、もう一度接続してください。' },
          { status: 409 },
        )
      }
      throw err
    }

    const created = await createIntegration({ organizationId, type, displayName, config: mergedConfig, actor })

    // credential を暗号化して credentials DB に保存
    if (credential) {
      try {
        await storeCredential({
          integrationId: created.id,
          organizationId,
          integrationType: type,
          payload: credential,
        })
      } catch (err) {
        // 鍵のない接続を残さない。Issue 用の接続は 1 つに限るため、残るとやり直しも 409 になる
        await discardCreatedIntegration({ integrationId: created.id, organizationId, actor })
        throw err
      }
    }

    // 預かった認証情報を表す管理レコード（Credential / Location / システムノート）を自動生成する
    // （spec-integration-credential-self-management.md §5.1）。接続自体は成立しているため、
    // 失敗しても 5xx にはせず、次回の認証情報上書き時の自己修復パスに任せる
    if (credential) {
      try {
        await syncManagedInventoryForIntegration({
          organizationId,
          integrationId: created.id,
          integrationType: type,
          integrationDisplayName: created.displayName,
          credential,
          integrationConfig: mergedConfig,
          actor,
        })
      } catch (err) {
        console.error('[integrations] 管理レコードの自動生成に失敗しました', err)
      }
    }

    return NextResponse.json({ integration: created }, { status: 201 })
  },
)
