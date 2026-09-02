import { createScanLogCollector } from './scan-log-collector'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => {
  const fetchOrganizationApiKeysMock = vi.fn()
  const fetchWorkspaceNamesMock = vi.fn()

  const txCredentialFindFirstMock = vi.fn()
  const txWhereMock = vi.fn().mockResolvedValue(undefined)
  const txSetMock = vi.fn((_: unknown) => ({ where: txWhereMock }))
  const txValuesMock = vi.fn().mockResolvedValue(undefined)
  const txInsertMock = vi.fn(() => ({ values: txValuesMock }))
  const txUpdateMock = vi.fn(() => ({ set: txSetMock }))

  const integrationsFindFirstMock = vi.fn()
  const transactionMock = vi.fn()
  const readAnthropicCredentialMock = vi.fn()
  const resolveServiceKeyTypeMock = vi.fn()
  const autoActivateForIntegrationMock = vi.fn().mockResolvedValue(null)
  const syncCredentialPresenceMock = vi.fn().mockResolvedValue(undefined)

  return {
    fetchOrganizationApiKeysMock,
    fetchWorkspaceNamesMock,
    txCredentialFindFirstMock,
    txWhereMock,
    txSetMock,
    txValuesMock,
    txInsertMock,
    txUpdateMock,
    integrationsFindFirstMock,
    transactionMock,
    readAnthropicCredentialMock,
    resolveServiceKeyTypeMock,
    autoActivateForIntegrationMock,
    syncCredentialPresenceMock,
  }
})

vi.mock('./anthropic-fetch', () => ({
  fetchOrganizationApiKeys: mocks.fetchOrganizationApiKeysMock,
  fetchWorkspaceNames: mocks.fetchWorkspaceNamesMock,
}))

vi.mock('./scan-helpers', () => ({
  syncCredentialPresence: mocks.syncCredentialPresenceMock,
}))

vi.mock('@seiton/credentials-db/reader', () => ({
  readAnthropicCredential: mocks.readAnthropicCredentialMock,
}))

vi.mock('@seiton/db', () => {
  const mockTx = {
    query: {
      identityCredentials: { findFirst: mocks.txCredentialFindFirstMock },
    },
    insert: mocks.txInsertMock,
    update: mocks.txUpdateMock,
  }
  mocks.transactionMock.mockImplementation(
    async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx),
  )
  return {
    db: {
      query: { integrations: { findFirst: mocks.integrationsFindFirstMock } },
      transaction: mocks.transactionMock,
    },
    integrations: {},
    identityCredentials: {},
    resolveServiceKeyType: mocks.resolveServiceKeyTypeMock,
    autoActivateForIntegration: mocks.autoActivateForIntegrationMock,
  }
})

import { scanAnthropicIntegration } from './anthropic'

const KEY_ACTIVE = {
  apiKeyId: 'apikey_01',
  name: 'ci',
  partialKeyHint: 'sk-ant-api03-R2D...igAA',
  status: 'active',
  workspaceId: 'wrkspc_01',
  createdAt: '2026-01-01T00:00:00Z',
  createdByUserId: 'user_01',
}
const KEY_INACTIVE = {
  apiKeyId: 'apikey_02',
  name: 'old',
  partialKeyHint: 'sk-ant-api03-XYZ...ABCD',
  status: 'inactive',
  workspaceId: null,
  createdAt: null,
  createdByUserId: null,
}

function setupHappyPath() {
  mocks.integrationsFindFirstMock.mockResolvedValue({
    id: 'int-1',
    organizationId: 'org-1',
    type: 'anthropic',
    displayName: 'Claude',
  })
  mocks.readAnthropicCredentialMock.mockResolvedValue({ type: 'anthropic', adminApiKey: 'sk-ant-admin01-secret' })
  mocks.resolveServiceKeyTypeMock.mockResolvedValue({ serviceId: 'svc-claude', keyTypeId: 'kt-api-key' })
  mocks.fetchOrganizationApiKeysMock.mockResolvedValue([KEY_ACTIVE, KEY_INACTIVE])
  mocks.fetchWorkspaceNamesMock.mockResolvedValue(new Map([['wrkspc_01', 'Production']]))
  mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)
}

describe('scanAnthropicIntegration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupHappyPath()
  })

  it('anthropic 以外のインテグレーションは拒否する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValue({ id: 'int-1', organizationId: 'org-1', type: 'cloudflare' })

    await expect(scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())).rejects.toThrow(
      'not an Anthropic integration',
    )
  })

  it('認証情報が未設定なら失敗する', async () => {
    mocks.readAnthropicCredentialMock.mockResolvedValue(null)

    await expect(scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())).rejects.toThrow(
      'credential is not configured',
    )
  })

  it('API キーごとに Credential を作成し、状態付きで存在を同期する', async () => {
    const result = await scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())

    expect(mocks.autoActivateForIntegrationMock).toHaveBeenCalledWith('org-1', 'anthropic', expect.anything())
    expect(mocks.resolveServiceKeyTypeMock).toHaveBeenCalledWith('org-1', 'Claude', 'API Key')

    expect(mocks.txValuesMock).toHaveBeenCalledTimes(2)
    const inserted = mocks.txValuesMock.mock.calls[0]![0] as Record<string, unknown>
    expect(inserted).toMatchObject({
      organizationId: 'org-1',
      serviceId: 'svc-claude',
      keyTypeId: 'kt-api-key',
      purpose: 'Claude API Key: ci',
      identifierHint: 'sk-ant-api03-R2D...igAA',
      configUrl: 'https://console.anthropic.com/settings/keys',
      enrichmentSource: 'scanner',
      sensitivityLevel: 'high',
      issuerCredentialId: 'apikey_01',
    })
    // 発行元の状態は存在の同期ヘルパー経由で書く（作成時には持たせない）
    expect(inserted).not.toHaveProperty('issuerStatus')
    expect((inserted['permissions'] as { details: Record<string, unknown> }).details).toEqual({
      status: 'active',
      workspaceId: 'wrkspc_01',
      workspaceName: 'Production',
      createdAt: '2026-01-01T00:00:00Z',
      createdByUserId: 'user_01',
    })

    // 名前が無いキーは ID を用途に使う
    const second = mocks.txValuesMock.mock.calls[1]![0] as Record<string, unknown>
    expect(second['purpose']).toBe('Claude API Key: old')

    expect(mocks.syncCredentialPresenceMock).toHaveBeenCalledTimes(1)
    const params = mocks.syncCredentialPresenceMock.mock.calls[0]![1] as {
      seenCredentialIds: string[]
      issuerStateById: Map<string, { issuerStatus: string | null; issuerCredentialId: string | null }>
      complete: boolean
      keyTypeId: string
    }
    expect(params.keyTypeId).toBe('kt-api-key')
    expect(params.complete).toBe(true)
    expect(params.seenCredentialIds).toHaveLength(2)
    expect(params.issuerStateById.get(params.seenCredentialIds[0]!)).toEqual({
      issuerStatus: 'active',
      issuerCredentialId: 'apikey_01',
    })
    expect(params.issuerStateById.get(params.seenCredentialIds[1]!)).toEqual({
      issuerStatus: 'inactive',
      issuerCredentialId: 'apikey_02',
    })

    expect(result).toMatchObject({ found: 2, credentialsCreated: 2, created: 0, deleted: 0 })
    expect(result.summary).toEqual([
      { resource: 'anthropic_api_keys', found: 2, credentialsCreated: 2, credentialsUpdated: 0 },
    ])
  })

  it('既存の Credential は発行元 ID で突合し、状態が変わっていれば permissions を更新する', async () => {
    mocks.fetchOrganizationApiKeysMock.mockResolvedValue([KEY_ACTIVE])
    mocks.txCredentialFindFirstMock.mockResolvedValueOnce({
      id: 'cred-existing',
      permissions: { source: 'scanner', summary: 'anthropic-api-key', details: { status: 'inactive' } },
      configUrl: 'https://console.anthropic.com/settings/keys',
    })

    const result = await scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())

    expect(mocks.txValuesMock).not.toHaveBeenCalled()
    expect(mocks.txSetMock).toHaveBeenCalledTimes(1)
    const set = mocks.txSetMock.mock.calls[0]![0] as Record<string, unknown>
    expect(set).toHaveProperty('permissions')
    expect(set).not.toHaveProperty('purpose')
    expect(result.credentialsCreated).toBe(0)
    expect(result.summary?.[0]?.credentialsUpdated).toBe(1)

    const params = mocks.syncCredentialPresenceMock.mock.calls[0]![1] as { seenCredentialIds: string[] }
    expect(params.seenCredentialIds).toEqual(['cred-existing'])
  })

  it('発行元 ID で見つからなければ同じ部分ヒントの手動登録行（発行元 ID 未設定）を引き取る', async () => {
    mocks.fetchOrganizationApiKeysMock.mockResolvedValue([KEY_ACTIVE])
    mocks.txCredentialFindFirstMock
      .mockResolvedValueOnce(undefined) // issuer_credential_id での突合
      .mockResolvedValueOnce({ id: 'cred-manual', permissions: null, configUrl: null })

    await scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())

    expect(mocks.txCredentialFindFirstMock).toHaveBeenCalledTimes(2)
    expect(mocks.txValuesMock).not.toHaveBeenCalled()
    const params = mocks.syncCredentialPresenceMock.mock.calls[0]![1] as {
      seenCredentialIds: string[]
      issuerStateById: Map<string, unknown>
    }
    expect(params.seenCredentialIds).toEqual(['cred-manual'])
    expect(params.issuerStateById.get('cred-manual')).toEqual({ issuerStatus: 'active', issuerCredentialId: 'apikey_01' })
  })

  it('変更が無い既存行は更新しない', async () => {
    mocks.fetchOrganizationApiKeysMock.mockResolvedValue([KEY_ACTIVE])
    mocks.txCredentialFindFirstMock.mockResolvedValueOnce({
      id: 'cred-existing',
      permissions: {
        source: 'scanner',
        summary: 'anthropic-api-key',
        details: {
          status: 'active',
          workspaceId: 'wrkspc_01',
          workspaceName: 'Production',
          createdAt: '2026-01-01T00:00:00Z',
          createdByUserId: 'user_01',
        },
      },
      configUrl: 'https://console.anthropic.com/settings/keys',
    })

    const result = await scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())

    expect(mocks.txSetMock).not.toHaveBeenCalled()
    expect(result.summary?.[0]?.credentialsUpdated).toBe(0)
  })

  it('API キー一覧の取得失敗はスキャン全体を失敗させる（DB に触れない）', async () => {
    mocks.fetchOrganizationApiKeysMock.mockRejectedValue(new Error('401 (itest)'))

    await expect(scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())).rejects.toThrow('401')
    expect(mocks.transactionMock).not.toHaveBeenCalled()
    expect(mocks.syncCredentialPresenceMock).not.toHaveBeenCalled()
  })

  it('ワークスペース一覧の取得失敗は警告を残して継続する', async () => {
    mocks.fetchWorkspaceNamesMock.mockImplementation(async (_key: string, onFailure?: () => void) => {
      onFailure?.()
      return new Map()
    })
    const collector = createScanLogCollector()

    await scanAnthropicIntegration('int-1', 'org-1', collector)

    expect(collector.hasWarnings()).toBe(true)
    expect(mocks.txValuesMock).toHaveBeenCalledTimes(2)
    const inserted = mocks.txValuesMock.mock.calls[0]![0] as Record<string, unknown>
    expect((inserted['permissions'] as { details: Record<string, unknown> }).details['workspaceName']).toBeNull()
  })

  it('ワークスペース一覧の取得失敗時は既存行のワークスペース名を維持し、更新扱いにしない', async () => {
    mocks.fetchOrganizationApiKeysMock.mockResolvedValue([KEY_ACTIVE])
    mocks.fetchWorkspaceNamesMock.mockImplementation(async (_key: string, onFailure?: () => void) => {
      onFailure?.()
      return new Map()
    })
    mocks.txCredentialFindFirstMock.mockResolvedValueOnce({
      id: 'cred-existing',
      permissions: {
        source: 'scanner',
        summary: 'anthropic-api-key',
        details: {
          status: 'active',
          workspaceId: 'wrkspc_01',
          workspaceName: 'Production',
          createdAt: '2026-01-01T00:00:00Z',
          createdByUserId: 'user_01',
        },
      },
      configUrl: 'https://console.anthropic.com/settings/keys',
    })

    const result = await scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())

    // 名前を null で上書きしない = 差分なし = 更新なし
    expect(mocks.txSetMock).not.toHaveBeenCalled()
    expect(result.summary?.[0]?.credentialsUpdated).toBe(0)
  })

  it('Claude サービスを解決できない場合は警告して Credential を作らない', async () => {
    mocks.resolveServiceKeyTypeMock.mockResolvedValue(null)
    const collector = createScanLogCollector()

    const result = await scanAnthropicIntegration('int-1', 'org-1', collector)

    expect(collector.hasWarnings()).toBe(true)
    expect(mocks.transactionMock).not.toHaveBeenCalled()
    expect(result).toMatchObject({ found: 2, credentialsCreated: 0 })
  })
})
