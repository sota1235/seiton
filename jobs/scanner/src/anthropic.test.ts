import { createScanLogCollector } from './scan-log-collector'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => {
  const fetchOrganizationApiKeysMock = vi.fn()
  const fetchWorkspaceNamesMock = vi.fn()

  const txCredentialFindManyMock = vi.fn()
  const txWhereMock = vi.fn().mockResolvedValue(undefined)
  const txSetMock = vi.fn((_: unknown) => ({ where: txWhereMock }))
  const txValuesMock = vi.fn().mockResolvedValue(undefined)
  const txInsertMock = vi.fn(() => ({ values: txValuesMock }))
  const txUpdateMock = vi.fn(() => ({ set: txSetMock }))

  const integrationsFindFirstMock = vi.fn()
  const transactionMock = vi.fn()
  const readAnthropicCredentialMock = vi.fn()
  const createAnthropicAuthMock = vi.fn()
  const isTenantServiceAccountOwnedByMock = vi.fn()
  const resolveServiceKeyTypeMock = vi.fn()
  const autoActivateForIntegrationMock = vi.fn().mockResolvedValue(null)
  const syncCredentialPresenceMock = vi.fn().mockResolvedValue(undefined)

  return {
    fetchOrganizationApiKeysMock,
    fetchWorkspaceNamesMock,
    txCredentialFindManyMock,
    txWhereMock,
    txSetMock,
    txValuesMock,
    txInsertMock,
    txUpdateMock,
    integrationsFindFirstMock,
    transactionMock,
    readAnthropicCredentialMock,
    createAnthropicAuthMock,
    isTenantServiceAccountOwnedByMock,
    resolveServiceKeyTypeMock,
    autoActivateForIntegrationMock,
    syncCredentialPresenceMock,
  }
})

vi.mock('./anthropic-auth', () => ({ createAnthropicAuth: mocks.createAnthropicAuthMock }))
vi.mock('./anthropic-fetch', async (importOriginal) => ({
  AnthropicApiError: (await importOriginal<typeof import('./anthropic-fetch')>()).AnthropicApiError,
  fetchOrganizationApiKeys: mocks.fetchOrganizationApiKeysMock,
  fetchWorkspaceNames: mocks.fetchWorkspaceNamesMock,
}))

vi.mock('./scan-helpers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./scan-helpers')>()
  return {
    ...actual,
    syncCredentialPresence: mocks.syncCredentialPresenceMock,
  }
})

vi.mock('@seiton/credentials-db/reader', () => ({
  readAnthropicCredential: mocks.readAnthropicCredentialMock,
}))

vi.mock('@seiton/db', () => {
  const mockTx = {
    query: {
      identityCredentials: { findMany: mocks.txCredentialFindManyMock },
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
    isTenantServiceAccountOwnedBy: mocks.isTenantServiceAccountOwnedByMock,
  }
})

import { scanAnthropicIntegration } from './anthropic'
import { AnthropicApiError } from './anthropic-fetch'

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

/** KEY_ACTIVE をスキャン済みの既存行（jsonb から読み戻した想定でキー順を並び替えてある） */
const EXISTING_ACTIVE = {
  id: 'cred-existing',
  issuerCredentialId: 'apikey_01',
  identifierHint: 'sk-ant-api03-R2D...igAA',
  permissions: {
    source: 'scanner',
    summary: 'anthropic-api-key',
    details: {
      status: 'active',
      createdAt: '2026-01-01T00:00:00Z',
      workspaceId: 'wrkspc_01',
      workspaceName: 'Production',
      createdByUserId: 'user_01',
    },
  },
  configUrl: 'https://console.anthropic.com/settings/keys',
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
  mocks.txCredentialFindManyMock.mockResolvedValue([])
}

type PresenceParams = {
  seenCredentialIds: string[]
  issuerStatusById: Map<string, string | null>
  complete: boolean
  keyTypeId: string
  now: Date
}

function presenceParams(): PresenceParams {
  return mocks.syncCredentialPresenceMock.mock.calls[0]![1] as PresenceParams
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
    // 突合対象は 1 回の findMany で読む（キーごとの SELECT にしない）
    expect(mocks.txCredentialFindManyMock).toHaveBeenCalledTimes(1)

    expect(mocks.txValuesMock).toHaveBeenCalledTimes(2)
    const inserted = mocks.txValuesMock.mock.calls[0]![0] as Record<string, unknown>
    expect(inserted).toMatchObject({
      organizationId: 'org-1',
      serviceId: 'svc-claude',
      keyTypeId: 'kt-api-key',
      // 名前は作成時にキー名から自動生成する
      name: 'ci',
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
    const params = presenceParams()
    expect(params.keyTypeId).toBe('kt-api-key')
    expect(params.complete).toBe(true)
    expect(params.seenCredentialIds).toHaveLength(2)
    expect(params.issuerStatusById.get(params.seenCredentialIds[0]!)).toBe('active')
    expect(params.issuerStatusById.get(params.seenCredentialIds[1]!)).toBe('inactive')
    // 作成時刻と同期時刻は同じ now を使う
    expect(inserted['createdAt']).toBe(params.now)

    expect(result).toMatchObject({ found: 2, credentialsCreated: 2, created: 0, deleted: 0 })
    expect(result.summary).toEqual([
      { resource: 'anthropic_api_keys', found: 2, credentialsCreated: 2, credentialsUpdated: 0 },
    ])
  })

  it('既存の Credential は発行元 ID で突合し、状態が変わっていれば permissions を更新する', async () => {
    mocks.fetchOrganizationApiKeysMock.mockResolvedValue([{ ...KEY_ACTIVE, status: 'inactive' }])
    mocks.txCredentialFindManyMock.mockResolvedValue([EXISTING_ACTIVE])

    const result = await scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())

    expect(mocks.txValuesMock).not.toHaveBeenCalled()
    expect(mocks.txSetMock).toHaveBeenCalledTimes(1)
    const set = mocks.txSetMock.mock.calls[0]![0] as Record<string, unknown>
    expect(set).toHaveProperty('permissions')
    expect(set).not.toHaveProperty('purpose')
    // 名前の自動生成は作成時のみ。既存行ではユーザーの編集を上書きしない
    expect(set).not.toHaveProperty('name')
    // 突合済みの行に発行元 ID を書き直さない
    expect(set).not.toHaveProperty('issuerCredentialId')
    expect(result.credentialsCreated).toBe(0)
    expect(result.summary?.[0]?.credentialsUpdated).toBe(1)

    const params = presenceParams()
    expect(params.seenCredentialIds).toEqual(['cred-existing'])
    expect(params.issuerStatusById.get('cred-existing')).toBe('inactive')
  })

  it('発行元 ID で見つからなければ同じ部分ヒントの手動登録行（発行元 ID 未設定）を引き取り、発行元 ID を持たせる', async () => {
    mocks.fetchOrganizationApiKeysMock.mockResolvedValue([KEY_ACTIVE])
    mocks.txCredentialFindManyMock.mockResolvedValue([
      { id: 'cred-manual', issuerCredentialId: null, identifierHint: KEY_ACTIVE.partialKeyHint, permissions: null, configUrl: null },
    ])

    await scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())

    expect(mocks.txValuesMock).not.toHaveBeenCalled()
    expect(mocks.txSetMock).toHaveBeenCalledTimes(1)
    const set = mocks.txSetMock.mock.calls[0]![0] as Record<string, unknown>
    expect(set).toMatchObject({ issuerCredentialId: 'apikey_01', configUrl: 'https://console.anthropic.com/settings/keys' })
    expect(set).toHaveProperty('permissions')
    const params = presenceParams()
    expect(params.seenCredentialIds).toEqual(['cred-manual'])
    expect(params.issuerStatusById.get('cred-manual')).toBe('active')
  })

  it('人間が書いた permissions（source が scanner 以外）はスキャンの詳細で上書きしない', async () => {
    mocks.fetchOrganizationApiKeysMock.mockResolvedValue([KEY_ACTIVE])
    mocks.txCredentialFindManyMock.mockResolvedValue([
      {
        id: 'cred-manual',
        issuerCredentialId: null,
        identifierHint: KEY_ACTIVE.partialKeyHint,
        permissions: { source: 'manual', freeText: '請求バッチ用（読み取りのみ）' },
        configUrl: 'https://console.anthropic.com/settings/keys',
      },
    ])

    const result = await scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())

    // 引き取りのための発行元 ID だけを書き、permissions には触れない
    expect(mocks.txSetMock).toHaveBeenCalledTimes(1)
    const set = mocks.txSetMock.mock.calls[0]![0] as Record<string, unknown>
    expect(set).toMatchObject({ issuerCredentialId: 'apikey_01' })
    expect(set).not.toHaveProperty('permissions')
    expect(result.summary?.[0]?.credentialsUpdated).toBe(1)
  })

  it('変更が無い既存行は更新しない（jsonb のキー順の違いは差分とみなさない）', async () => {
    mocks.fetchOrganizationApiKeysMock.mockResolvedValue([KEY_ACTIVE])
    mocks.txCredentialFindManyMock.mockResolvedValue([EXISTING_ACTIVE])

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

  it('ワークスペース一覧の取得失敗は警告を残して継続し、新規行の名前は空にする', async () => {
    mocks.fetchWorkspaceNamesMock.mockResolvedValue(null)
    const collector = createScanLogCollector()

    await scanAnthropicIntegration('int-1', 'org-1', collector)

    expect(collector.hasWarnings()).toBe(true)
    expect(mocks.txValuesMock).toHaveBeenCalledTimes(2)
    const inserted = mocks.txValuesMock.mock.calls[0]![0] as Record<string, unknown>
    expect((inserted['permissions'] as { details: Record<string, unknown> }).details['workspaceName']).toBeNull()
  })

  it('ワークスペース一覧の取得失敗時は同じワークスペースに居る既存行の名前を維持し、更新扱いにしない', async () => {
    mocks.fetchOrganizationApiKeysMock.mockResolvedValue([KEY_ACTIVE])
    mocks.fetchWorkspaceNamesMock.mockResolvedValue(null)
    mocks.txCredentialFindManyMock.mockResolvedValue([EXISTING_ACTIVE])

    const result = await scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())

    expect(mocks.txSetMock).not.toHaveBeenCalled()
    expect(result.summary?.[0]?.credentialsUpdated).toBe(0)
  })

  it('ワークスペース一覧の取得失敗時でも、所属ワークスペースが変わった行には古い名前を引き継がない', async () => {
    mocks.fetchOrganizationApiKeysMock.mockResolvedValue([{ ...KEY_ACTIVE, workspaceId: 'wrkspc_02' }])
    mocks.fetchWorkspaceNamesMock.mockResolvedValue(null)
    mocks.txCredentialFindManyMock.mockResolvedValue([EXISTING_ACTIVE])

    await scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())

    expect(mocks.txSetMock).toHaveBeenCalledTimes(1)
    const set = mocks.txSetMock.mock.calls[0]![0] as { permissions: { details: Record<string, unknown> } }
    expect(set.permissions.details).toMatchObject({ workspaceId: 'wrkspc_02', workspaceName: null })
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

describe('scanAnthropicIntegration（キーレス）', () => {
  const KEYLESS = {
    type: 'anthropic',
    authMethod: 'workload_identity',
    serviceAccountEmail: 'tenant-abc@seiton-agents.iam.gserviceaccount.com',
    anthropicOrganizationId: '12345678-90ab-cdef-1234-567890abcdef',
    federationRuleId: 'fdrl_01AbCd',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    setupHappyPath()
    mocks.readAnthropicCredentialMock.mockResolvedValue(KEYLESS)
    mocks.isTenantServiceAccountOwnedByMock.mockResolvedValue(true)
  })

  it('自組織のテナント SA であることを確かめてからスキャンする', async () => {
    const result = await scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())

    expect(mocks.isTenantServiceAccountOwnedByMock).toHaveBeenCalledWith('org-1', KEYLESS.serviceAccountEmail)
    expect(mocks.createAnthropicAuthMock).toHaveBeenCalledWith(KEYLESS)
    expect(result.credentialsCreated).toBe(2)
  })

  it('自組織のテナント SA でなければ、トークンを取得せずに中止する', async () => {
    mocks.isTenantServiceAccountOwnedByMock.mockResolvedValue(false)

    await expect(scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())).rejects.toThrow(
      'この組織で有効なテナントサービスアカウントではない',
    )
    expect(mocks.createAnthropicAuthMock).not.toHaveBeenCalled()
    expect(mocks.fetchOrganizationApiKeysMock).not.toHaveBeenCalled()
  })

  it('Admin API に 403 で拒否されたら、ルールの権限を案内する', async () => {
    mocks.fetchOrganizationApiKeysMock.mockRejectedValue(new AnthropicApiError('forbidden', 403))

    await expect(scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())).rejects.toMatchObject({
      status: 403,
      message: expect.stringContaining('org:admin'),
    })
  })

  it('Admin API Key 方式の 403 には、ルールの案内を付けない', async () => {
    mocks.readAnthropicCredentialMock.mockResolvedValue({ type: 'anthropic', adminApiKey: 'key' })
    mocks.fetchOrganizationApiKeysMock.mockRejectedValue(new AnthropicApiError('forbidden', 403))

    await expect(scanAnthropicIntegration('int-1', 'org-1', createScanLogCollector())).rejects.toThrow(/^forbidden$/)
    expect(mocks.isTenantServiceAccountOwnedByMock).not.toHaveBeenCalled()
  })
})
