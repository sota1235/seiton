import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createHash, createPublicKey, generateKeyPairSync } from 'node:crypto'

const mocks = vi.hoisted(() => ({
  releaseManagedInventory: vi.fn().mockResolvedValue(undefined),
  usersFindFirst: vi.fn(),
  syncManagedInventory: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  db: { query: { users: { findFirst: mocks.usersFindFirst } } },
  users: {},
  syncManagedInventory: mocks.syncManagedInventory,
  releaseManagedInventory: mocks.releaseManagedInventory,
}))

import {
  extractManagedCredentialInfo,
  syncManagedInventoryForIntegration,
  managedInventoryErrorResponse,
} from './managed-inventory'

function generateTestPrivateKey(): string {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  return privateKey.export({ type: 'pkcs1', format: 'pem' }) as string
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('extractManagedCredentialInfo', () => {
  it('gcp: SA キー JSON の private_key_id 全文とコンソール URL を導出する', () => {
    const result = extractManagedCredentialInfo({
      type: 'gcp',
      serviceAccountKeyJson: JSON.stringify({
        private_key_id: 'abcdef0123456789abcdef0123456789abcdef01',
        client_email: 'sa@p1.iam.gserviceaccount.com',
        private_key: 'x',
      }),
      organizationId: null,
      projectId: 'p1',
    })

    // スキャナが SA キー Credential に格納するキー ID と同じ規約（§5.7）
    expect(result.identifierHint).toBe('abcdef0123456789abcdef0123456789abcdef01')
    expect(result.configUrl).toBe(
      'https://console.cloud.google.com/iam-admin/serviceaccounts?project=p1',
    )
  })

  it('gcp: private_key_id / projectId が無い場合は null', () => {
    const result = extractManagedCredentialInfo({
      type: 'gcp',
      serviceAccountKeyJson: JSON.stringify({ client_email: 'a@b', private_key: 'x' }),
      organizationId: null,
      projectId: null,
    })

    expect(result.identifierHint).toBeNull()
    expect(result.configUrl).toBeNull()
  })

  it('github: GitHub App 設定ページと同じフィンガープリントを導出する', () => {
    const privateKey = generateTestPrivateKey()
    const result = extractManagedCredentialInfo({
      type: 'github',
      appId: '12345',
      privateKey,
      installationId: 678,
      method: 'private_key',
    })

    // openssl rsa -pubout -outform DER | openssl sha256 -binary | openssl base64 と同じ値
    const expected = createHash('sha256')
      .update(createPublicKey(privateKey).export({ type: 'spki', format: 'der' }))
      .digest('base64')
    expect(result.identifierHint).toBe(expected)
    expect(result.configUrl).toBe('https://github.com/settings/apps')
  })

  it('cloudflare: トークン値の SHA-256 フィンガープリントとダッシュボード URL を導出する', () => {
    const apiToken = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_Ab'
    const result = extractManagedCredentialInfo({
      type: 'cloudflare',
      apiToken,
      accountId: '0123456789abcdef0123456789abcdef',
    })

    expect(result.identifierHint).toBe(createHash('sha256').update(apiToken).digest('base64'))
    expect(result.configUrl).toBe(
      'https://dash.cloudflare.com/0123456789abcdef0123456789abcdef/api-tokens',
    )
  })

  it('cloudflare: 正規化できないトークンの identifierHint は null', () => {
    const result = extractManagedCredentialInfo({
      type: 'cloudflare',
      apiToken: 'broken token',
      accountId: '0123456789abcdef0123456789abcdef',
    })

    expect(result.identifierHint).toBeNull()
  })

  it('onepassword: トークン値の SHA-256 フィンガープリントと Service Account 管理ページ URL を導出する', () => {
    const token = `ops_${'A'.repeat(40)}`
    const result = extractManagedCredentialInfo(
      { type: 'onepassword', serviceAccountToken: token },
      { onepasswordAccountUrl: 'https://my.1password.com' },
    )

    expect(result.identifierHint).toBe(createHash('sha256').update(token).digest('base64'))
    expect(result.configUrl).toBe(
      'https://my.1password.com/developer/infrastructure/serviceaccounts',
    )
  })

  it('onepassword: アカウント URL 未設定なら configUrl は null、不正トークンの identifierHint は null', () => {
    const result = extractManagedCredentialInfo({
      type: 'onepassword',
      serviceAccountToken: 'not-a-token',
    })

    expect(result.identifierHint).toBeNull()
    expect(result.configUrl).toBeNull()
  })

  it('anthropic: Claude Console と同じ部分ヒントと Admin keys ページの URL を導出する', () => {
    const result = extractManagedCredentialInfo({
      type: 'anthropic',
      adminApiKey: `sk-ant-admin01-abc${'x'.repeat(40)}wxyz`,
    })

    expect(result.identifierHint).toBe('sk-ant-admin01-abc...wxyz')
    expect(result.configUrl).toBe('https://console.anthropic.com/settings/admin-keys')
  })

  it('anthropic: 形式が不正なキーの identifierHint は null', () => {
    const result = extractManagedCredentialInfo({ type: 'anthropic', adminApiKey: 'not-a-key' })

    expect(result.identifierHint).toBeNull()
  })

  it('openai: 部分ヒントと Admin keys ページの URL を導出する', () => {
    const result = extractManagedCredentialInfo({
      type: 'openai',
      adminApiKey: `sk-admin-${'x'.repeat(40)}wxyz`,
    })

    expect(result).toEqual({
      identifierHint: 'sk-admin-...wxyz',
      configUrl: 'https://platform.openai.com/settings/organization/admin-keys',
    })
  })
})

describe('extractManagedCredentialInfo (devin)', () => {
  it('キーのフィンガープリントと Devin API 設定ページの URL を導出する', () => {
    const apiKey = `cog_${'A'.repeat(40)}`
    const result = extractManagedCredentialInfo({ type: 'devin', apiKey, organizationId: null })

    expect(result.identifierHint).toBe(createHash('sha256').update(apiKey).digest('base64'))
    expect(result.configUrl).toBe('https://app.devin.ai/settings/devin-api')
  })
})

describe('syncManagedInventoryForIntegration', () => {
  it('接続ユーザーのメールアドレスを解決して同期に渡す', async () => {
    mocks.usersFindFirst.mockResolvedValue({ email: 'user@example.com' })
    mocks.syncManagedInventory.mockResolvedValue({ outcome: 'created' })

    await syncManagedInventoryForIntegration({
      organizationId: 'org-1',
      integrationId: 'int-1',
      integrationType: 'gcp',
      integrationDisplayName: 'Google Cloud',
      credential: {
        type: 'gcp',
        serviceAccountKeyJson: JSON.stringify({
          private_key_id: 'key-id-1',
          client_email: 'a@b',
          private_key: 'x',
        }),
        organizationId: null,
        projectId: 'p1',
      },
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.syncManagedInventory).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        integrationId: 'int-1',
        integrationType: 'gcp',
        identifierHint: 'key-id-1',
        userId: 'user-1',
        userEmail: 'user@example.com',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    )
  })
})

describe('managedInventoryErrorResponse', () => {
  // モックされた @seiton/db 経由でも動くよう、instanceof ではなく name / code で判定する
  function makeManagedError(): Error {
    const err = new Error('接続中は削除できません') as Error & {
      code: string
      integrationId: string
    }
    err.name = 'ManagedInventoryError'
    err.code = 'MANAGED_BY_INTEGRATION'
    err.integrationId = 'int-1'
    return err
  }

  it('ManagedInventoryError を 409 レスポンスに変換する', async () => {
    const res = managedInventoryErrorResponse(makeManagedError())

    expect(res?.status).toBe(409)
    const body = await res?.json()
    expect(body).toMatchObject({
      code: 'MANAGED_BY_INTEGRATION',
      integrationId: 'int-1',
    })
  })

  it('該当しないエラーは null を返す（呼び出し元で rethrow させる）', () => {
    expect(managedInventoryErrorResponse(new Error('other'))).toBeNull()
    const wrongCode = new Error('x')
    wrongCode.name = 'ManagedInventoryError'
    expect(managedInventoryErrorResponse(wrongCode)).toBeNull()
    expect(managedInventoryErrorResponse('not-an-error')).toBeNull()
  })
})

describe('syncManagedInventoryForIntegration（キーレス方式）', () => {
  it('impersonation では管理レコードを作らず、残っていれば phantom-only で解除する', async () => {
    await syncManagedInventoryForIntegration({
      organizationId: 'org-1',
      integrationId: 'int-1',
      integrationType: 'gcp',
      integrationDisplayName: 'Google Cloud',
      credential: {
        type: 'gcp',
        authMethod: 'impersonation',
        serviceAccountEmail: 'tenant-abc@seiton-agents-staging.iam.gserviceaccount.com',
        organizationId: null,
        projectId: 'customer-project',
      },
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    // 預かるキーが存在しないため、セルフインベントリの登録は行わない
    expect(mocks.syncManagedInventory).not.toHaveBeenCalled()
    // 残っている管理レコードは解除する。実体のない誤登録（hint なし）のみ削除し、
    // キー方式から切り替えた実在キーのレコードは通常 Credential 化して棚卸しに残す
    expect(mocks.releaseManagedInventory).toHaveBeenCalledWith({
      integrationId: 'int-1',
      organizationId: 'org-1',
      deleteCredential: 'phantom-only',
      actor: { actorType: 'user', actorId: 'user-1' },
    })
  })

  it('Anthropic の workload_identity でも管理レコードを作らず、phantom-only で解除する', async () => {
    await syncManagedInventoryForIntegration({
      organizationId: 'org-1',
      integrationId: 'int-1',
      integrationType: 'anthropic',
      integrationDisplayName: 'Claude',
      credential: {
        type: 'anthropic',
        authMethod: 'workload_identity',
        serviceAccountEmail: 'tenant-abc@seiton-agents-staging.iam.gserviceaccount.com',
        anthropicOrganizationId: '12345678-90ab-cdef-1234-567890abcdef',
        federationRuleId: 'fdrl_01AbCdEfGhIjKlMnOpQrStUv',
      },
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.syncManagedInventory).not.toHaveBeenCalled()
    expect(mocks.releaseManagedInventory).toHaveBeenCalledWith(
      expect.objectContaining({ integrationId: 'int-1', deleteCredential: 'phantom-only' }),
    )
  })

  it('キー方式（authMethod: service_account_key）は従来どおり登録する', async () => {
    await syncManagedInventoryForIntegration({
      organizationId: 'org-1',
      integrationId: 'int-1',
      integrationType: 'gcp',
      integrationDisplayName: 'Google Cloud',
      credential: {
        type: 'gcp',
        authMethod: 'service_account_key',
        serviceAccountKeyJson: JSON.stringify({
          type: 'service_account',
          project_id: 'p',
          private_key_id: 'key-id',
          client_email: 'sa@p.iam.gserviceaccount.com',
        }),
        organizationId: null,
        projectId: 'p',
      },
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.releaseManagedInventory).not.toHaveBeenCalled()
    expect(mocks.syncManagedInventory).toHaveBeenCalled()
  })
})
