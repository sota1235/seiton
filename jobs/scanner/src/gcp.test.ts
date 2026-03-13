import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mocks = vi.hoisted(() => {
  // GCP クライアントモック
  const listSecretsAsyncMock = vi.fn()
  const saListMock = vi.fn()
  const saKeysListMock = vi.fn()
  const listProjectsAsyncMock = vi.fn()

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

  // DB transaction 内部のモック（nhiLinks 用）
  const txNhiLinksFindFirstMock = vi.fn()

  // DB top-level モック
  const integrationsFindFirstMock = vi.fn()
  const transactionMock = vi.fn()

  // shared モック
  const getGCPConfigMock = vi.fn()

  return {
    listSecretsAsyncMock,
    saListMock,
    saKeysListMock,
    listProjectsAsyncMock,
    txFindFirstMock,
    txReturningMock,
    txWhereMock,
    txSetMock,
    txValuesMock,
    txInsertMock,
    txUpdateMock,
    txCredentialFindFirstMock,
    txNhiLinksFindFirstMock,
    integrationsFindFirstMock,
    transactionMock,
    getGCPConfigMock,
  }
})

// GCP SDK モック
vi.mock('@google-cloud/secret-manager', () => {
  function SecretManagerServiceClient(this: Record<string, unknown>) {
    this.listSecretsAsync = mocks.listSecretsAsyncMock
  }
  return { SecretManagerServiceClient }
})

vi.mock('@google-cloud/resource-manager', () => {
  function ProjectsClient(this: Record<string, unknown>) {
    this.listProjectsAsync = mocks.listProjectsAsyncMock
  }
  return { ProjectsClient }
})

vi.mock('googleapis', () => ({
  google: {
    iam: vi.fn(() => ({
      projects: {
        serviceAccounts: {
          list: mocks.saListMock,
          keys: { list: mocks.saKeysListMock },
        },
      },
    })),
  },
}))

vi.mock('google-auth-library', () => {
  function GoogleAuth(this: Record<string, unknown>) {
    this.scopes = []
  }
  return { GoogleAuth }
})

// shared モック
vi.mock('@seiton/shared', () => ({
  getGCPConfig: mocks.getGCPConfigMock,
}))

// DB モック
vi.mock('@seiton/db', () => {
  const mockTx = {
    query: {
      identityLocations: { findFirst: mocks.txFindFirstMock },
      identityCredentials: { findFirst: mocks.txCredentialFindFirstMock },
      nhiLinks: { findFirst: mocks.txNhiLinksFindFirstMock },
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
      insert: vi.fn(() => ({ values: vi.fn().mockResolvedValue(undefined) })),
      update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn().mockResolvedValue([]) })) })),
      transaction: mocks.transactionMock,
    },
    integrations: {},
    identityLocations: {},
    identityCredentials: {},
    nhiLinks: {},
  }
})

import { discoverGCPResources, scanGCPIntegration } from './gcp'

describe('discoverGCPResources', () => {
  beforeEach(() => vi.clearAllMocks())

  it('Secret Manager シークレットと SA キーを並列探索して返す', async () => {
    // Secret Manager モック
    const secretManagerMock = {
      listSecretsAsync: vi.fn().mockReturnValue((async function* () {
        yield {
          name: 'projects/my-project/secrets/MY_SECRET',
          createTime: { seconds: 1704067200 },
          labels: {},
          replication: null,
        }
      })()),
    }

    // IAM モック
    const iamMock = {
      projects: {
        serviceAccounts: {
          list: vi.fn().mockResolvedValueOnce({
            data: {
              accounts: [{ email: 'sa@proj.iam.gserviceaccount.com', displayName: 'SA' }],
              nextPageToken: null,
            },
          }),
          keys: {
            list: vi.fn().mockResolvedValueOnce({
              data: {
                keys: [{
                  name: 'projects/my-project/serviceAccounts/sa@proj.iam.gserviceaccount.com/keys/key-1',
                  keyType: 'USER_MANAGED',
                }],
              },
            }),
          },
        },
      },
    }

    const result = await discoverGCPResources(
      secretManagerMock as any,
      iamMock as any,
      ['my-project'],
    )

    expect(result.secrets).toHaveLength(1)
    expect(result.secrets[0]?.name).toBe('MY_SECRET')
    expect(result.serviceAccountKeys).toHaveLength(1)
    expect(result.serviceAccountKeys[0]?.keyId).toBe('key-1')
  })
})

describe('scanGCPIntegration', () => {
  const mockIntegration = {
    id: 'integration-1',
    organizationId: 'org-1',
    type: 'gcp' as const,
    config: {},
    displayName: 'Test GCP',
  }

  const mockGCPConfig = {
    organizationId: null as string | null,
    projectId: 'test-project' as string | null,
    serviceAccountKeyJson: JSON.stringify({
      type: 'service_account',
      project_id: 'test-project',
      private_key_id: 'key-id',
      private_key: 'fake-key',
      client_email: 'sa@test-project.iam.gserviceaccount.com',
      client_id: '123',
    }),
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getGCPConfigMock.mockReturnValue(mockGCPConfig)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  function setupEmptyDiscovery() {
    // Secret Manager: 空
    mocks.listSecretsAsyncMock.mockReturnValue((async function* () {
      // no secrets
    })())
    // IAM: SA なし
    mocks.saListMock.mockResolvedValueOnce({
      data: { accounts: [], nextPageToken: null },
    })
  }

  function setupSecretsDiscovery(secrets: Array<{ name: string; labels?: Record<string, string> }>) {
    mocks.listSecretsAsyncMock.mockReturnValue((async function* () {
      for (const s of secrets) {
        yield {
          name: `projects/test-project/secrets/${s.name}`,
          createTime: { seconds: 1704067200 },
          labels: s.labels ?? {},
          replication: null,
        }
      }
    })())
    // SA なし
    mocks.saListMock.mockResolvedValueOnce({
      data: { accounts: [], nextPageToken: null },
    })
  }

  function setupSAKeysDiscovery(saEmail: string, keys: Array<{ keyId: string }>) {
    // Secret Manager: 空
    mocks.listSecretsAsyncMock.mockReturnValue((async function* () {
      // no secrets
    })())
    // SA 一覧
    mocks.saListMock.mockResolvedValueOnce({
      data: {
        accounts: [{ email: saEmail, displayName: 'Test SA' }],
        nextPageToken: null,
      },
    })
    // SA キー
    mocks.saKeysListMock.mockResolvedValueOnce({
      data: {
        keys: keys.map((k) => ({
          name: `projects/test-project/serviceAccounts/${saEmail}/keys/${k.keyId}`,
          keyType: 'USER_MANAGED',
          keyAlgorithm: 'KEY_ALG_RSA_2048',
        })),
      },
    })
  }

  it('GCP integration が未設定の場合エラーをスローする', async () => {
    mocks.getGCPConfigMock.mockReturnValue(null)

    await expect(scanGCPIntegration('integration-1', 'org-1')).rejects.toThrow('not configured')
  })

  it('インテグレーションが存在しない場合エラーをスローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(undefined)

    await expect(scanGCPIntegration('unknown-id', 'org-1')).rejects.toThrow('not found')
  })

  it('GCP 以外のインテグレーションタイプはエラーをスローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      ...mockIntegration,
      type: 'github',
    })

    await expect(scanGCPIntegration('integration-1', 'org-1')).rejects.toThrow(
      'not a GCP integration',
    )
  })

  it('新規シークレットを identity_location として INSERT する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSecretsDiscovery([{ name: 'NEW_SECRET' }])
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)

    const result = await scanGCPIntegration('integration-1', 'org-1')

    expect(result).toEqual({ found: 1, created: 1, updated: 0, deleted: 0, serviceAccountKeysCreated: 0 })
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(1)
  })

  it('既存シークレットを UPDATE（lastSeenAt・rawMetadata 更新）する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSecretsDiscovery([{ name: 'EXISTING' }])
    mocks.txFindFirstMock.mockResolvedValueOnce({ id: 'loc-1' })

    const result = await scanGCPIntegration('integration-1', 'org-1')

    expect(result).toEqual({ found: 1, created: 0, updated: 1, deleted: 0, serviceAccountKeysCreated: 0 })
    expect(mocks.txInsertMock).not.toHaveBeenCalled()
    const setCall = mocks.txSetMock.mock.calls[0]?.[0]
    expect(setCall).toMatchObject({ deletedAt: null })
  })

  it('スキャンで検出されなくなったシークレットを soft-delete する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSecretsDiscovery([{ name: 'CURRENT' }])
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)
    mocks.txReturningMock.mockResolvedValueOnce([{ id: 'loc-old' }])

    const result = await scanGCPIntegration('integration-1', 'org-1')

    expect(result.deleted).toBe(1)
    const softDeleteSetCall = mocks.txSetMock.mock.calls.at(-1)?.[0]
    expect(softDeleteSetCall).toMatchObject({ deletedAt: expect.any(Date) })
  })

  it('シークレットが 0 件の場合、既存のすべての location を soft-delete する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupEmptyDiscovery()
    mocks.txReturningMock.mockResolvedValueOnce([{ id: 'loc-1' }, { id: 'loc-2' }])

    const result = await scanGCPIntegration('integration-1', 'org-1')

    expect(result).toEqual({ found: 0, created: 0, updated: 0, deleted: 2, serviceAccountKeysCreated: 0 })
  })

  it('SA キー検出時に gcp_sa_key Location + Credential + Link が作成される', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSAKeysDiscovery('sa@test.iam.gserviceaccount.com', [{ keyId: 'abcdef123456' }])

    // Location findFirst → 存在しない
    mocks.txFindFirstMock.mockResolvedValue(undefined)
    // Credential findFirst → 存在しない
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)
    // NHI Link findFirst → 存在しない
    mocks.txNhiLinksFindFirstMock.mockResolvedValue(undefined)

    const result = await scanGCPIntegration('integration-1', 'org-1')

    expect(result.serviceAccountKeysCreated).toBe(1)
    // Location (gcp_sa_key) + Credential + Link = 3 inserts
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(3)
  })

  it('同じ SA キーの2回目のスキャンでは credential/link が重複作成されない', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSAKeysDiscovery('sa@test.iam.gserviceaccount.com', [{ keyId: 'abcdef123456' }])

    // Location findFirst → 既存
    mocks.txFindFirstMock.mockResolvedValue({ id: 'loc-existing' })
    // Credential findFirst → 既存
    mocks.txCredentialFindFirstMock.mockResolvedValue({ id: 'cred-existing' })
    // NHI Link findFirst → 既存
    mocks.txNhiLinksFindFirstMock.mockResolvedValue({ id: 'link-existing' })

    const result = await scanGCPIntegration('integration-1', 'org-1')

    expect(result.serviceAccountKeysCreated).toBe(0)
    expect(mocks.txInsertMock).not.toHaveBeenCalled()
  })

  it('同一 SA の複数キーで Location は1つだけ作成される', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSAKeysDiscovery('sa@test.iam.gserviceaccount.com', [
      { keyId: 'key-id-aaaaaa' },
      { keyId: 'key-id-bbbbbb' },
    ])

    // Location findFirst → 存在しない（1回目のみ、2回目はキャッシュ済み）
    mocks.txFindFirstMock.mockResolvedValue(undefined)
    // Credential findFirst → 存在しない
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)
    // NHI Link findFirst → 存在しない
    mocks.txNhiLinksFindFirstMock.mockResolvedValue(undefined)

    const result = await scanGCPIntegration('integration-1', 'org-1')

    expect(result.serviceAccountKeysCreated).toBe(2)
    // Location 1 + Credential 2 + Link 2 = 5 inserts
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(5)
  })

  it('labels から setterEmail を抽出する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSecretsDiscovery([{ name: 'SECRET_WITH_OWNER', labels: { owner: 'user@example.com' } }])
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)

    await scanGCPIntegration('integration-1', 'org-1')

    // INSERT の values 呼び出しを確認
    const insertValues = mocks.txValuesMock.mock.calls[0]?.[0]
    expect(insertValues).toMatchObject({
      setterEmail: 'user@example.com',
    })
  })

  it('labels の created_by を優先的に setterEmail として抽出する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSecretsDiscovery([{
      name: 'SECRET_MULTI_LABELS',
      labels: { created_by: 'creator@example.com', owner: 'owner@example.com' },
    }])
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)

    await scanGCPIntegration('integration-1', 'org-1')

    const insertValues = mocks.txValuesMock.mock.calls[0]?.[0]
    expect(insertValues).toMatchObject({
      setterEmail: 'creator@example.com',
    })
  })

  it('Organization ID 設定時に複数プロジェクトをスキャンする', async () => {
    mocks.getGCPConfigMock.mockReturnValue({
      organizationId: 'org-123',
      projectId: null,
      serviceAccountKeyJson: mockGCPConfig.serviceAccountKeyJson,
    })
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)

    // Organization のプロジェクト一覧
    mocks.listProjectsAsyncMock.mockReturnValue((async function* () {
      yield { projectId: 'project-a', displayName: 'Project A', state: 'ACTIVE' }
      yield { projectId: 'project-b', displayName: 'Project B', state: 'ACTIVE' }
    })())

    // project-a: Secret Manager
    mocks.listSecretsAsyncMock
      .mockReturnValueOnce((async function* () {
        yield {
          name: 'projects/project-a/secrets/SECRET_A',
          createTime: { seconds: 1704067200 },
          labels: {},
          replication: null,
        }
      })())
      // project-b: Secret Manager
      .mockReturnValueOnce((async function* () {
        yield {
          name: 'projects/project-b/secrets/SECRET_B',
          createTime: { seconds: 1704067200 },
          labels: {},
          replication: null,
        }
      })())

    // 両プロジェクトの SA: 空
    mocks.saListMock
      .mockResolvedValueOnce({ data: { accounts: [], nextPageToken: null } })
      .mockResolvedValueOnce({ data: { accounts: [], nextPageToken: null } })

    // Location findFirst → 存在しない
    mocks.txFindFirstMock.mockResolvedValue(undefined)

    const result = await scanGCPIntegration('integration-1', 'org-1')

    expect(result.found).toBe(2)
    expect(result.created).toBe(2)
  })

  it('Organization ID と Project ID 両方設定時に Organization 優先', async () => {
    mocks.getGCPConfigMock.mockReturnValue({
      organizationId: 'org-123',
      projectId: 'test-project',
      serviceAccountKeyJson: mockGCPConfig.serviceAccountKeyJson,
    })
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)

    // Organization のプロジェクト一覧: 1つ返す
    mocks.listProjectsAsyncMock.mockReturnValue((async function* () {
      yield { projectId: 'org-project-1', displayName: 'Org Project 1', state: 'ACTIVE' }
    })())

    // org-project-1 の探索
    mocks.listSecretsAsyncMock.mockReturnValueOnce((async function* () {
      yield {
        name: 'projects/org-project-1/secrets/ORG_SECRET',
        createTime: { seconds: 1704067200 },
        labels: {},
        replication: null,
      }
    })())
    mocks.saListMock.mockResolvedValueOnce({
      data: { accounts: [], nextPageToken: null },
    })

    mocks.txFindFirstMock.mockResolvedValue(undefined)

    const result = await scanGCPIntegration('integration-1', 'org-1')

    // Organization の1プロジェクトのみスキャン（test-project は無視）
    expect(result.found).toBe(1)
    expect(result.created).toBe(1)
    // listProjectsAsync が呼ばれている = Organization 経由
    expect(mocks.listProjectsAsyncMock).toHaveBeenCalled()
  })

  it('Organization ID のみ設定時に正常動作する', async () => {
    mocks.getGCPConfigMock.mockReturnValue({
      organizationId: 'org-456',
      projectId: null,
      serviceAccountKeyJson: mockGCPConfig.serviceAccountKeyJson,
    })
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)

    mocks.listProjectsAsyncMock.mockReturnValue((async function* () {
      yield { projectId: 'single-project', displayName: 'Single', state: 'ACTIVE' }
    })())

    mocks.listSecretsAsyncMock.mockReturnValueOnce((async function* () {
      // no secrets
    })())
    mocks.saListMock.mockResolvedValueOnce({
      data: { accounts: [], nextPageToken: null },
    })

    const result = await scanGCPIntegration('integration-1', 'org-1')

    expect(result.found).toBe(0)
    expect(mocks.listProjectsAsyncMock).toHaveBeenCalled()
  })
})
