import { generateKeyPairSync } from 'node:crypto'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => {
  const secretManagerCtorMock = vi.fn()
  const projectsCtorMock = vi.fn()
  const foldersCtorMock = vi.fn()
  const iamMock = vi.fn(() => ({ kind: 'iam' }))
  const apikeysMock = vi.fn(() => ({ kind: 'apikeys' }))
  const googleAuthCtorMock = vi.fn()
  const impersonatedCtorMock = vi.fn()
  const resolveGCPSourceAuthClientMock = vi.fn()
  return {
    secretManagerCtorMock,
    projectsCtorMock,
    foldersCtorMock,
    iamMock,
    apikeysMock,
    googleAuthCtorMock,
    impersonatedCtorMock,
    resolveGCPSourceAuthClientMock,
  }
})

vi.mock('@google-cloud/secret-manager', () => {
  function SecretManagerServiceClient(this: Record<string, unknown>, options: unknown) {
    mocks.secretManagerCtorMock(options)
  }
  return { SecretManagerServiceClient }
})

vi.mock('@google-cloud/resource-manager', () => {
  function ProjectsClient(this: Record<string, unknown>, options: unknown) {
    mocks.projectsCtorMock(options)
  }
  function FoldersClient(this: Record<string, unknown>, options: unknown) {
    mocks.foldersCtorMock(options)
  }
  return { ProjectsClient, FoldersClient }
})

vi.mock('@googleapis/iam', () => ({ iam: mocks.iamMock }))
vi.mock('@googleapis/apikeys', () => ({ apikeys: mocks.apikeysMock }))

vi.mock('google-auth-library', () => {
  function GoogleAuth(this: Record<string, unknown>, options: Record<string, unknown>) {
    mocks.googleAuthCtorMock(options)
    Object.assign(this, options)
  }
  function Impersonated(this: Record<string, unknown>, options: Record<string, unknown>) {
    mocks.impersonatedCtorMock(options)
    Object.assign(this, options)
  }
  return { GoogleAuth, Impersonated }
})

// 実装（ADC 依存）だけを差し替え、定数等の他の export はそのまま通す
vi.mock('./gcp-source-auth', async (importActual) => ({
  ...(await importActual<typeof import('./gcp-source-auth')>()),
  resolveGCPSourceAuthClient: mocks.resolveGCPSourceAuthClientMock,
}))

import { createGCPClients } from './gcp-clients'

function makeServiceAccountKeyJson(): string {
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  })
  return JSON.stringify({
    type: 'service_account',
    project_id: 'test-project',
    private_key_id: 'key-id-1',
    private_key: privateKey,
    client_email: 'scanner@test-project.iam.gserviceaccount.com',
    client_id: '123',
  })
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('createGCPClients (service_account_key)', () => {
  it('正規化済みキーで GoogleAuth を構築する', async () => {
    const keyJson = makeServiceAccountKeyJson()
    await createGCPClients({
      authMethod: 'service_account_key',
      serviceAccountKeyJson: keyJson,
    })

    expect(mocks.googleAuthCtorMock).toHaveBeenCalledWith(
      expect.objectContaining({
        credentials: expect.objectContaining({ client_email: 'scanner@test-project.iam.gserviceaccount.com' }),
        scopes: ['https://www.googleapis.com/auth/cloud-platform'],
      }),
    )
    // impersonation の経路は通らない
    expect(mocks.impersonatedCtorMock).not.toHaveBeenCalled()
    expect(mocks.resolveGCPSourceAuthClientMock).not.toHaveBeenCalled()
  })

  it('壊れたキーはクライアント構築前に失敗する', async () => {
    await expect(
      createGCPClients({ authMethod: 'service_account_key', serviceAccountKeyJson: 'not-json' }),
    ).rejects.toThrow('サービスアカウントキーを読み込めません')
  })

  it('保存済みの JSON が type: external_account なら GoogleAuth に渡さない', async () => {
    const key = JSON.parse(makeServiceAccountKeyJson()) as Record<string, unknown>
    const serviceAccountKeyJson = JSON.stringify({ ...key, type: 'external_account' })

    await expect(
      createGCPClients({ authMethod: 'service_account_key', serviceAccountKeyJson }),
    ).rejects.toThrow('type が service_account である必要があります')
    expect(mocks.googleAuthCtorMock).not.toHaveBeenCalled()
  })
})

describe('createGCPClients (impersonation)', () => {
  it('source credentials からテナント SA を impersonate してクライアントを構築する', async () => {
    const sourceClient = { kind: 'source-client' }
    mocks.resolveGCPSourceAuthClientMock.mockResolvedValue(sourceClient)

    await createGCPClients({
      authMethod: 'impersonation',
      serviceAccountEmail: 'tenant-abc@seiton-agents.iam.gserviceaccount.com',
    })

    expect(mocks.impersonatedCtorMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceClient,
        targetPrincipal: 'tenant-abc@seiton-agents.iam.gserviceaccount.com',
        targetScopes: ['https://www.googleapis.com/auth/cloud-platform'],
      }),
    )
    // GoogleAuth は impersonated クライアントを包む
    expect(mocks.googleAuthCtorMock).toHaveBeenCalledWith(
      expect.objectContaining({
        authClient: expect.objectContaining({
          targetPrincipal: 'tenant-abc@seiton-agents.iam.gserviceaccount.com',
        }),
      }),
    )
    // 全クライアントが同じ auth を受け取る
    const auth = mocks.secretManagerCtorMock.mock.calls[0]?.[0] as { auth: unknown }
    expect(mocks.projectsCtorMock).toHaveBeenCalledWith(expect.objectContaining({ auth: auth.auth }))
    expect(mocks.foldersCtorMock).toHaveBeenCalledWith(expect.objectContaining({ auth: auth.auth }))
    expect(mocks.iamMock).toHaveBeenCalledWith(expect.objectContaining({ version: 'v1', auth: auth.auth }))
    expect(mocks.apikeysMock).toHaveBeenCalledWith(expect.objectContaining({ version: 'v2', auth: auth.auth }))
  })

  it('メールアドレスを正規化（trim・小文字化）して targetPrincipal に使う', async () => {
    mocks.resolveGCPSourceAuthClientMock.mockResolvedValue({})
    await createGCPClients({
      authMethod: 'impersonation',
      serviceAccountEmail: '  Tenant-ABC@Seiton-Agents.iam.gserviceaccount.com ',
    })
    expect(mocks.impersonatedCtorMock).toHaveBeenCalledWith(
      expect.objectContaining({
        targetPrincipal: 'tenant-abc@seiton-agents.iam.gserviceaccount.com',
      }),
    )
  })

  it('不正なメールアドレスは source credentials 解決前に失敗する', async () => {
    await expect(
      createGCPClients({ authMethod: 'impersonation', serviceAccountEmail: 'someone@gmail.com' }),
    ).rejects.toThrow('メールアドレスが不正です')
    expect(mocks.resolveGCPSourceAuthClientMock).not.toHaveBeenCalled()
  })

  it('source credentials の解決失敗はそのまま伝播する', async () => {
    mocks.resolveGCPSourceAuthClientMock.mockRejectedValue(new Error('ADC unavailable'))
    await expect(
      createGCPClients({
        authMethod: 'impersonation',
        serviceAccountEmail: 'tenant-abc@seiton-agents.iam.gserviceaccount.com',
      }),
    ).rejects.toThrow('ADC unavailable')
  })
})
