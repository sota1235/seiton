import { createScanLogCollector } from './scan-log-collector'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => {
  // cloudflare-fetch モック
  const fetchWorkersScriptsMock = vi.fn()
  const fetchWorkersScriptSecretsMock = vi.fn()
  const fetchAccountApiTokensMock = vi.fn()
  const fetchSelfTokenIdMock = vi.fn()

  // DB transaction 内部のモック（identityLocations 用）
  const txFindFirstMock = vi.fn()
  const txReturningMock = vi.fn().mockResolvedValue([])
  const txWhereMock = vi.fn(() => ({ returning: txReturningMock }))
  const txSetMock = vi.fn((_: unknown) => ({ where: txWhereMock }))
  const txValuesMock = vi.fn().mockResolvedValue(undefined)
  const txInsertMock = vi.fn(() => ({ values: txValuesMock }))
  const txUpdateMock = vi.fn(() => ({ set: txSetMock }))

  // DB transaction 内部のモック（identityCredentials 用）
  const txCredentialFindFirstMock = vi.fn()

  // DB top-level モック
  const integrationsFindFirstMock = vi.fn()
  const transactionMock = vi.fn()

  // credentials-db モック
  const readCloudflareCredentialMock = vi.fn()

  // service-config-service モック
  const resolveServiceKeyTypeMock = vi.fn()
  const autoActivateForIntegrationMock = vi.fn().mockResolvedValue(null)
  const resolveLocationTypeMock = vi.fn()

  return {
    fetchWorkersScriptsMock,
    fetchWorkersScriptSecretsMock,
    fetchAccountApiTokensMock,
    fetchSelfTokenIdMock,
    txFindFirstMock,
    txReturningMock,
    txWhereMock,
    txSetMock,
    txValuesMock,
    txInsertMock,
    txUpdateMock,
    txCredentialFindFirstMock,
    integrationsFindFirstMock,
    transactionMock,
    readCloudflareCredentialMock,
    resolveServiceKeyTypeMock,
    autoActivateForIntegrationMock,
    resolveLocationTypeMock,
  }
})

vi.mock('./cloudflare-fetch', () => ({
  fetchWorkersScripts: mocks.fetchWorkersScriptsMock,
  fetchWorkersScriptSecrets: mocks.fetchWorkersScriptSecretsMock,
  fetchAccountApiTokens: mocks.fetchAccountApiTokensMock,
  fetchSelfTokenId: mocks.fetchSelfTokenIdMock,
}))

// credentials-db モック
vi.mock('@seiton/credentials-db/reader', () => ({
  readCloudflareCredential: mocks.readCloudflareCredentialMock,
}))

// DB モック
vi.mock('@seiton/db', () => {
  const mockTx = {
    query: {
      identityLocations: { findFirst: mocks.txFindFirstMock },
      identityCredentials: { findFirst: mocks.txCredentialFindFirstMock },
    },
    insert: mocks.txInsertMock,
    update: mocks.txUpdateMock,
  }
  mocks.transactionMock.mockImplementation(
    async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx),
  )

  return {
    LOCATION_TYPE_KEYS: {
      GITHUB_REPO_SECRET: 'github_repo_secret',
      GITHUB_ORG_SECRET: 'github_org_secret',
      GITHUB_ENV_SECRET: 'github_env_secret',
      GITHUB_REPO: 'github_repo',
      GCP_SECRET_MANAGER: 'gcp_secret_manager',
      AWS_SECRETS_MANAGER: 'aws_secrets_manager',
      CLOUDFLARE_WORKERS_SECRET: 'cloudflare_workers_secret',
    },
    db: {
      query: { integrations: { findFirst: mocks.integrationsFindFirstMock } },
      insert: vi.fn(() => ({ values: vi.fn().mockResolvedValue(undefined) })),
      update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn().mockResolvedValue([]) })) })),
      transaction: mocks.transactionMock,
    },
    integrations: {},
    identityLocations: {},
    identityCredentials: {},
    resolveServiceKeyType: mocks.resolveServiceKeyTypeMock,
    autoActivateForIntegration: mocks.autoActivateForIntegrationMock,
    resolveLocationType: mocks.resolveLocationTypeMock,
  }
})

import { discoverCloudflareResources, scanCloudflareIntegration } from './cloudflare'

const ACCOUNT_ID = '0123456789abcdef0123456789abcdef'

function setupHappyPath() {
  mocks.integrationsFindFirstMock.mockResolvedValue({
    id: 'int-1',
    organizationId: 'org-1',
    type: 'cloudflare',
    displayName: 'Cloudflare',
  })
  mocks.readCloudflareCredentialMock.mockResolvedValue({
    type: 'cloudflare',
    apiToken: 'secret-token',
    accountId: ACCOUNT_ID,
  })
  mocks.resolveLocationTypeMock.mockResolvedValue({ serviceId: 'svc-1', typeId: 'type-1' })
  mocks.resolveServiceKeyTypeMock.mockResolvedValue({ serviceId: 'svc-1', keyTypeId: 'kt-1' })
  mocks.fetchWorkersScriptsMock.mockResolvedValue([
    { scriptName: 'my-worker', rawMetadata: { id: 'my-worker' } },
  ])
  mocks.fetchWorkersScriptSecretsMock.mockResolvedValue([
    {
      scriptName: 'my-worker',
      secretName: 'API_KEY',
      locationType: 'cloudflare_workers_secret',
      rawMetadata: { name: 'API_KEY', type: 'secret_text', scriptName: 'my-worker' },
    },
  ])
  mocks.fetchAccountApiTokensMock.mockResolvedValue([
    { tokenId: 'token-1', name: 'ci-token', status: 'active', lastUsedAt: null, rawMetadata: { id: 'token-1', expiresOn: null, lastUsedOn: null, permissionGroups: [] } },
  ])
  mocks.fetchSelfTokenIdMock.mockResolvedValue('self-token-id')
  mocks.txFindFirstMock.mockResolvedValue(undefined)
  mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)
  mocks.txReturningMock.mockResolvedValue([])
}

const tokenUsedAt = (lastUsedAt: Date | null) => ({
  tokenId: 'token-1',
  name: 'ci-token',
  status: 'active',
  lastUsedAt,
  rawMetadata: { id: 'token-1', expiresOn: null, lastUsedOn: lastUsedAt?.toISOString() ?? null, permissionGroups: [] },
})

describe('discoverCloudflareResources', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('スクリプトごとのシークレットとアカウントトークンを収集して返す', async () => {
    mocks.fetchWorkersScriptsMock.mockResolvedValue([
      { scriptName: 'worker-a', rawMetadata: {} },
      { scriptName: 'worker-b', rawMetadata: {} },
    ])
    mocks.fetchWorkersScriptSecretsMock.mockImplementation(
      async (_token: string, _account: string, scriptName: string) => [
        {
          scriptName,
          secretName: 'API_KEY',
          locationType: 'cloudflare_workers_secret',
          rawMetadata: { name: 'API_KEY', scriptName },
        },
      ],
    )
    mocks.fetchAccountApiTokensMock.mockResolvedValue([
      { tokenId: 'token-1', name: 'ci', status: 'active', lastUsedAt: null, rawMetadata: {} },
    ])
    mocks.fetchSelfTokenIdMock.mockResolvedValue('self-1')

    const result = await discoverCloudflareResources('secret-token', ACCOUNT_ID)

    expect(result.secrets.map((s) => s.scriptName)).toEqual(['worker-a', 'worker-b'])
    expect(result.accountTokens).toHaveLength(1)
    expect(result.selfTokenId).toBe('self-1')
    expect(result.secretFetchFailedScriptNames).toEqual([])
    expect(result.scriptCount).toBe(2)
  })

  it('シークレット取得に失敗したスクリプトを failed として区別する（0 件とは扱わない）', async () => {
    mocks.fetchWorkersScriptsMock.mockResolvedValue([
      { scriptName: 'worker-a', rawMetadata: {} },
      { scriptName: 'worker-b', rawMetadata: {} },
    ])
    mocks.fetchWorkersScriptSecretsMock.mockImplementation(
      async (_token: string, _account: string, scriptName: string) => {
        if (scriptName === 'worker-b') throw new Error('permission denied')
        return [
          {
            scriptName,
            secretName: 'API_KEY',
            locationType: 'cloudflare_workers_secret',
            rawMetadata: { name: 'API_KEY', scriptName },
          },
        ]
      },
    )
    mocks.fetchAccountApiTokensMock.mockResolvedValue([])
    mocks.fetchSelfTokenIdMock.mockResolvedValue(null)

    const result = await discoverCloudflareResources('secret-token', ACCOUNT_ID)

    expect(result.secrets.map((s) => s.scriptName)).toEqual(['worker-a'])
    expect(result.secretFetchFailedScriptNames).toEqual(['worker-b'])
  })

  it('スクリプト一覧の取得失敗はそのまま throw する', async () => {
    mocks.fetchWorkersScriptsMock.mockRejectedValue(new Error('forbidden'))

    await expect(discoverCloudflareResources('secret-token', ACCOUNT_ID)).rejects.toThrow('forbidden')
  })
})

describe('scanCloudflareIntegration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupHappyPath()
  })

  it('インテグレーションが存在しない場合はエラーを投げる', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValue(undefined)

    await expect(scanCloudflareIntegration('int-x', 'org-1', createScanLogCollector())).rejects.toThrow('not found')
  })

  it('cloudflare 以外のインテグレーションはエラーを投げる', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValue({
      id: 'int-1',
      organizationId: 'org-1',
      type: 'github',
    })

    await expect(scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())).rejects.toThrow(
      'not a Cloudflare integration',
    )
  })

  it('認証情報が未設定の場合はエラーを投げる', async () => {
    mocks.readCloudflareCredentialMock.mockResolvedValue(null)

    await expect(scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())).rejects.toThrow(
      'credential is not configured',
    )
  })

  it('Cloudflare プリセットサービスを自動有効化する', async () => {
    await scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())

    expect(mocks.autoActivateForIntegrationMock).toHaveBeenCalledWith('org-1', 'cloudflare', {
      actorType: 'system',
      actorId: null,
    })
  })

  it('新規の Workers シークレットを identifier / path / configUrl 付きで INSERT する', async () => {
    const result = await scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())

    expect(mocks.txValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        integrationId: 'int-1',
        serviceId: 'svc-1',
        typeId: 'type-1',
        identifier: `cloudflare_workers_secret:${ACCOUNT_ID}:my-worker:API_KEY`,
        name: 'Workers Secret: my-worker / API_KEY',
        path: `${ACCOUNT_ID}/my-worker/API_KEY`,
        configUrl: `https://dash.cloudflare.com/${ACCOUNT_ID}/workers/services/view/my-worker/production/settings`,
      }),
    )
    expect(result.created).toBe(1)
    expect(result.found).toBe(2) // シークレット 1 件 + トークン 1 件
  })

  it('既存の Workers シークレットは lastSeenAt を更新し archivedAt を解除する', async () => {
    mocks.txFindFirstMock.mockResolvedValue({ id: 'loc-1' })

    const result = await scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())

    expect(result.updated).toBe(1)
    expect(mocks.txSetMock).toHaveBeenCalledWith(
      expect.objectContaining({ archivedAt: null, lastSeenAt: expect.any(Date) }),
    )
  })

  it('アカウント API トークンを Credential として作成する', async () => {
    const result = await scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())

    expect(mocks.resolveServiceKeyTypeMock).toHaveBeenCalledWith('org-1', 'Cloudflare', 'Account API Token')
    expect(mocks.txValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        keyTypeId: 'kt-1',
        // 名前は作成時にトークン名から自動生成する
        name: 'ci-token',
        purpose: 'Cloudflare Account API Token: ci-token',
        identifierHint: 'token-1',
        sensitivityLevel: 'high',
        enrichmentSource: 'scanner',
      }),
    )
    expect(result.credentialsCreated).toBe(1)
  })

  it('スキャンに使っているトークン自身は Credential の作成対象から除外する', async () => {
    mocks.fetchSelfTokenIdMock.mockResolvedValue('token-1')

    const result = await scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())

    expect(result.credentialsCreated).toBe(0)
    // location の INSERT のみ（トークンの INSERT はない）
    const credentialInserts = mocks.txValuesMock.mock.calls.filter(
      ([values]) => (values as Record<string, unknown>)['keyTypeId'] === 'kt-1',
    )
    expect(credentialInserts).toHaveLength(0)
  })

  it('verify で自トークンを特定できなかった回はトークン Credential の作成を見送る（二重登録防止）', async () => {
    mocks.fetchSelfTokenIdMock.mockResolvedValue(null)

    const result = await scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())

    expect(result.credentialsCreated).toBe(0)
    const credentialInserts = mocks.txValuesMock.mock.calls.filter(
      ([values]) => (values as Record<string, unknown>)['keyTypeId'] === 'kt-1',
    )
    expect(credentialInserts).toHaveLength(0)
    // location の取り込みは通常どおり行われる
    expect(result.created).toBe(1)
  })

  it('既存トークン Credential はステータス・権限の変更時のみ更新する', async () => {
    mocks.txCredentialFindFirstMock.mockResolvedValue({
      id: 'cred-1',
      permissions: {
        source: 'scanner',
        summary: 'account-api-token',
        details: { status: 'active', expiresOn: null, lastUsedOn: null, permissionGroups: [] },
      },
      configUrl: `https://dash.cloudflare.com/${ACCOUNT_ID}/api-tokens`,
    })

    const result = await scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())

    expect(result.credentialsCreated).toBe(0)
    // details が同一なので Credential の update は発生しない（location の INSERT のみ）
    const credentialUpdates = mocks.txSetMock.mock.calls.filter(
      ([values]) => 'permissions' in (values as Record<string, unknown>),
    )
    expect(credentialUpdates).toHaveLength(0)
  })

  it('トークンの有効期限を記録し、変わったら更新する', async () => {
    const tokenWithExpiry = {
      tokenId: 'token-1',
      name: 'ci-token',
      status: 'active',
      rawMetadata: { id: 'token-1', expiresOn: '2027-01-01T00:00:00Z', lastUsedOn: null, permissionGroups: [] },
    }
    const issuerExpiresAt = new Date('2027-01-01T00:00:00Z')

    mocks.fetchAccountApiTokensMock.mockResolvedValue([tokenWithExpiry])
    await scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())
    expect(mocks.txValuesMock).toHaveBeenCalledWith(expect.objectContaining({ identifierHint: 'token-1', issuerExpiresAt }))

    mocks.txCredentialFindFirstMock.mockResolvedValue({
      id: 'cred-1',
      permissions: null,
      configUrl: 'https://example.com',
      issuerExpiresAt: new Date('2026-06-01T00:00:00Z'),
    })
    await scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())
    expect(mocks.txSetMock).toHaveBeenCalledWith(expect.objectContaining({ issuerExpiresAt }))
  })

  it('新規トークンの最終使用日時を保存する', async () => {
    const lastUsedAt = new Date('2026-08-01T00:00:00Z')
    mocks.fetchAccountApiTokensMock.mockResolvedValue([tokenUsedAt(lastUsedAt)])
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)

    await scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())

    expect(mocks.txValuesMock).toHaveBeenCalledWith(expect.objectContaining({ identifierHint: 'token-1', lastUsedAt }))
  })

  it.each([
    ['前に進んだら更新する', '2026-07-01T00:00:00Z', '2026-08-01T00:00:00Z', true, 1],
    ['記録がなかった既存の行にも反映する', null, '2026-08-01T00:00:00Z', true, 1],
    ['変化がなければ更新しない', '2026-08-01T00:00:00Z', '2026-08-01T00:00:00Z', false, 0],
    // 次の 2 つは permissions に持つ値が変わるため、行の更新自体は行われる
    ['古い値では巻き戻さない', '2026-08-01T00:00:00Z', '2026-07-01T00:00:00Z', false, 1],
    ['取得できなくても既存の値を消さない', '2026-08-01T00:00:00Z', null, false, 1],
  ])('既存トークンの最終使用日時: %s', async (_label, stored, fetched, advanced, credentialsUpdated) => {
    const toDate = (value: string | null) => (value ? new Date(value) : null)
    const token = tokenUsedAt(toDate(fetched))
    mocks.fetchAccountApiTokensMock.mockResolvedValue([token])
    mocks.txCredentialFindFirstMock.mockResolvedValue({
      id: 'cred-1',
      configUrl: 'https://example.com',
      issuerExpiresAt: null,
      lastUsedAt: toDate(stored),
      permissions: {
        source: 'scanner',
        summary: 'account-api-token',
        details: { status: 'active', expiresOn: null, lastUsedOn: toDate(stored)?.toISOString() ?? null, permissionGroups: [] },
      },
    })

    const result = await scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())

    expect(result.credentialsUpdated).toBe(credentialsUpdated)
    expect(result.summary).toContainEqual(
      expect.objectContaining({ resource: 'cloudflare_account_api_tokens', credentialsUpdated }),
    )
    const writtenDates = mocks.txSetMock.mock.calls
      .map(([values]) => values as Record<string, unknown>)
      .filter((values) => 'lastUsedAt' in values)
      .map((values) => values['lastUsedAt'])
    expect(writtenDates).toEqual(advanced ? [toDate(fetched)] : [])
  })

  it('既存トークン Credential のステータスが変わった場合は permissions を上書きする', async () => {
    mocks.fetchAccountApiTokensMock.mockResolvedValue([
      {
        tokenId: 'token-1',
        name: 'ci-token',
        status: 'disabled',
        rawMetadata: { id: 'token-1', expiresOn: null, lastUsedOn: null, permissionGroups: [] },
      },
    ])
    mocks.txCredentialFindFirstMock.mockResolvedValue({
      id: 'cred-1',
      permissions: {
        source: 'scanner',
        summary: 'account-api-token',
        details: { status: 'active', expiresOn: null, lastUsedOn: null, permissionGroups: [] },
      },
      configUrl: `https://dash.cloudflare.com/${ACCOUNT_ID}/api-tokens`,
    })

    await scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())

    expect(mocks.txSetMock).toHaveBeenCalledWith(
      expect.objectContaining({
        permissions: expect.objectContaining({
          details: expect.objectContaining({ status: 'disabled' }),
        }),
      }),
    )
  })

  it('location type が解決できない場合はシークレットの保存をスキップする（エラーにしない）', async () => {
    mocks.resolveLocationTypeMock.mockResolvedValue(null)

    const result = await scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())

    // location の INSERT はないが、トークンの Credential 作成は行われる
    const locationInserts = mocks.txValuesMock.mock.calls.filter(
      ([values]) => 'identifier' in (values as Record<string, unknown>),
    )
    expect(locationInserts).toHaveLength(0)
    expect(result.credentialsCreated).toBe(1)
  })

  it('全スクリプトでシークレット取得に失敗した場合はスキャンを失敗させる（インベントリ全削除を防ぐ）', async () => {
    mocks.fetchWorkersScriptsMock.mockResolvedValue([
      { scriptName: 'worker-a', rawMetadata: {} },
      { scriptName: 'worker-b', rawMetadata: {} },
    ])
    mocks.fetchWorkersScriptSecretsMock.mockRejectedValue(new Error('permission denied'))

    await expect(scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())).rejects.toThrow(
      'Workers シークレットの取得が対象の全スクリプト',
    )
    expect(mocks.transactionMock).not.toHaveBeenCalled()
  })

  it('一部スクリプトの失敗ではスキャンを継続し soft-delete を実行する', async () => {
    mocks.fetchWorkersScriptsMock.mockResolvedValue([
      { scriptName: 'worker-a', rawMetadata: {} },
      { scriptName: 'worker-b', rawMetadata: {} },
    ])
    mocks.fetchWorkersScriptSecretsMock.mockImplementation(
      async (_token: string, _account: string, scriptName: string) => {
        if (scriptName === 'worker-b') throw new Error('permission denied')
        return [
          {
            scriptName,
            secretName: 'API_KEY',
            locationType: 'cloudflare_workers_secret',
            rawMetadata: { name: 'API_KEY', scriptName },
          },
        ]
      },
    )
    mocks.txReturningMock.mockResolvedValue([{ id: 'loc-deleted' }])

    const result = await scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())

    expect(result.created).toBe(1)
    expect(result.deleted).toBe(1)
  })

  it('スクリプトが 0 件でも既存 location の soft-delete は実行される', async () => {
    mocks.fetchWorkersScriptsMock.mockResolvedValue([])
    mocks.fetchAccountApiTokensMock.mockResolvedValue([])
    mocks.txReturningMock.mockResolvedValue([{ id: 'loc-1' }, { id: 'loc-2' }])

    const result = await scanCloudflareIntegration('int-1', 'org-1', createScanLogCollector())

    expect(result.deleted).toBe(2)
    expect(result.found).toBe(0)
  })
})
