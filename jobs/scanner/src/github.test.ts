import { describe, it, expect, vi, beforeEach } from 'vitest'

// vi.hoisted でモック変数をホイスト前に定義
const mocks = vi.hoisted(() => {
  const request = vi.fn()
  const getInstallationOctokit = vi.fn().mockResolvedValue({ request })
  return { request, getInstallationOctokit }
})

// @octokit/app モック — prototype に設定することで new App() が動作する
vi.mock('@octokit/app', () => {
  function App(this: Record<string, unknown>) {
    this.getInstallationOctokit = mocks.getInstallationOctokit
  }
  return { App }
})

// DB モック
vi.mock('@seiton/db', () => {
  const txFindFirstMock = vi.fn()
  const txReturningMock = vi.fn().mockResolvedValue([])
  const txWhereMock = vi.fn(() => ({ returning: txReturningMock }))
  const txSetMock = vi.fn(() => ({ where: txWhereMock }))
  const txValuesMock = vi.fn().mockResolvedValue(undefined)
  const txInsertMock = vi.fn(() => ({ values: txValuesMock }))
  const txUpdateMock = vi.fn(() => ({ set: txSetMock }))

  const mockTx = {
    query: { identityLocations: { findFirst: txFindFirstMock } },
    insert: txInsertMock,
    update: txUpdateMock,
    _mocks: { txFindFirstMock, txReturningMock, txWhereMock, txSetMock, txValuesMock, txInsertMock, txUpdateMock },
  }

  const transactionMock = vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx))

  return {
    db: {
      query: { integrations: { findFirst: vi.fn() } },
      insert: vi.fn(() => ({ values: vi.fn().mockResolvedValue(undefined) })),
      update: vi.fn(() => ({ set: vi.fn(() => ({ where: vi.fn().mockResolvedValue([]) })) })),
      transaction: transactionMock,
      _mockTx: mockTx,
    },
    integrations: {},
    identityLocations: {},
  }
})

import { db } from '@seiton/db'
import {
  fetchOrgSecrets,
  fetchRepoSecrets,
  fetchEnvSecrets,
  discoverSecrets,
  scanGitHubIntegration,
} from './github'
import { App } from '@octokit/app'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyMock = any

function getTx(): AnyMock {
  return (db as AnyMock)._mockTx
}

function makeMockOctokit() {
  return { request: mocks.request } as any
}

describe('fetchOrgSecrets', () => {
  beforeEach(() => vi.clearAllMocks())

  it('org secrets を DiscoveredSecret 形式に変換して返す', async () => {
    mocks.request.mockResolvedValueOnce({
      data: {
        secrets: [
          { name: 'MY_SECRET', visibility: 'all', created_at: '2024-01-01', updated_at: '2024-01-02', selected_repositories_url: null },
        ],
      },
    })

    const result = await fetchOrgSecrets(makeMockOctokit(), 'my-org')

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      name: 'MY_SECRET',
      path: 'my-org',
      locationType: 'github_org_secret',
      rawMetadata: expect.objectContaining({ name: 'MY_SECRET', visibility: 'all' }),
    })
  })

  it('API エラー時は空配列を返す', async () => {
    mocks.request.mockRejectedValueOnce(new Error('403 Forbidden'))

    const result = await fetchOrgSecrets(makeMockOctokit(), 'my-org')
    expect(result).toEqual([])
  })
})

describe('fetchRepoSecrets', () => {
  beforeEach(() => vi.clearAllMocks())

  it('repo secrets を DiscoveredSecret 形式に変換して返す', async () => {
    mocks.request.mockResolvedValueOnce({
      data: {
        secrets: [{ name: 'REPO_TOKEN', created_at: '2024-01-01', updated_at: '2024-01-02' }],
      },
    })

    const repo = { name: 'my-repo', full_name: 'my-org/my-repo' }
    const result = await fetchRepoSecrets(makeMockOctokit(), 'my-org', repo)

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      name: 'REPO_TOKEN',
      path: 'my-org/my-repo',
      locationType: 'github_repo_secret',
    })
  })

  it('API エラー時は空配列を返す', async () => {
    mocks.request.mockRejectedValueOnce(new Error('404 Not Found'))

    const result = await fetchRepoSecrets(makeMockOctokit(), 'my-org', { name: 'r', full_name: 'o/r' })
    expect(result).toEqual([])
  })
})

describe('fetchEnvSecrets', () => {
  beforeEach(() => vi.clearAllMocks())

  it('環境シークレットを DiscoveredSecret 形式に変換して返す', async () => {
    mocks.request
      .mockResolvedValueOnce({ data: { environments: [{ name: 'production' }] } })
      .mockResolvedValueOnce({
        data: {
          secrets: [{ name: 'PROD_SECRET', created_at: '2024-01-01', updated_at: '2024-01-01' }],
        },
      })

    const repo = { name: 'my-repo', full_name: 'my-org/my-repo' }
    const result = await fetchEnvSecrets(makeMockOctokit(), 'my-org', repo)

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      name: 'PROD_SECRET',
      path: 'my-org/my-repo/production',
      locationType: 'github_env_secret',
      rawMetadata: expect.objectContaining({ environment: 'production' }),
    })
  })

  it('環境一覧取得エラー時は空配列を返す', async () => {
    mocks.request.mockRejectedValueOnce(new Error('403 Forbidden'))

    const result = await fetchEnvSecrets(makeMockOctokit(), 'my-org', { name: 'r', full_name: 'o/r' })
    expect(result).toEqual([])
  })

  it('特定環境のシークレット取得エラーは他の環境をスキップせず続行する', async () => {
    mocks.request
      .mockResolvedValueOnce({
        data: { environments: [{ name: 'staging' }, { name: 'production' }] },
      })
      .mockRejectedValueOnce(new Error('403 staging'))
      .mockResolvedValueOnce({
        data: { secrets: [{ name: 'PROD_SECRET', created_at: '', updated_at: '' }] },
      })

    const result = await fetchEnvSecrets(makeMockOctokit(), 'my-org', { name: 'r', full_name: 'o/r' })

    expect(result).toHaveLength(1)
    expect(result[0]?.name).toBe('PROD_SECRET')
  })
})

describe('discoverSecrets', () => {
  beforeEach(() => vi.clearAllMocks())

  it('org・repo・env のシークレットを結合して返す', async () => {
    mocks.getInstallationOctokit.mockResolvedValueOnce({ request: mocks.request })
    mocks.request
      .mockResolvedValueOnce({ data: { secrets: [{ name: 'ORG_S', visibility: 'all', created_at: '', updated_at: '', selected_repositories_url: null }] } })
      .mockResolvedValueOnce({ data: { repositories: [{ name: 'repo1', full_name: 'org/repo1' }] } })
      .mockResolvedValueOnce({ data: { secrets: [{ name: 'REPO_S', created_at: '', updated_at: '' }] } })
      .mockResolvedValueOnce({ data: { environments: [] } })

    const app = new App({ appId: 'x', privateKey: 'x' }) as any
    const result = await discoverSecrets(app, 123, 'my-org')

    expect(result).toHaveLength(2)
    expect(result.map((s) => s.name)).toEqual(expect.arrayContaining(['ORG_S', 'REPO_S']))
  })

  it('リポジトリ取得エラー時は org secrets のみ返す', async () => {
    mocks.getInstallationOctokit.mockResolvedValueOnce({ request: mocks.request })
    mocks.request
      .mockResolvedValueOnce({ data: { secrets: [{ name: 'ORG_S', visibility: 'all', created_at: '', updated_at: '', selected_repositories_url: null }] } })
      .mockRejectedValueOnce(new Error('403'))

    const app = new App({ appId: 'x', privateKey: 'x' }) as any
    const result = await discoverSecrets(app, 123, 'my-org')

    expect(result).toHaveLength(1)
    expect(result[0]?.name).toBe('ORG_S')
  })
})

describe('scanGitHubIntegration', () => {
  const mockIntegration = {
    id: 'integration-1',
    organizationId: 'org-1',
    type: 'github' as const,
    config: { installationId: 123, orgName: 'test-org' },
    displayName: 'Test GitHub',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    process.env['GITHUB_APP_ID'] = 'test-app-id'
    process.env['GITHUB_APP_PRIVATE_KEY'] = 'test-private-key'
    // getInstallationOctokit → mocks.request を持つ octokit を返す
    mocks.getInstallationOctokit.mockResolvedValue({ request: mocks.request })
  })

  function setupRequestsForSecrets(secrets: Array<{ name: string }>) {
    mocks.request
      .mockResolvedValueOnce({
        data: {
          secrets: secrets.map((s) => ({ name: s.name, visibility: 'all', created_at: '', updated_at: '', selected_repositories_url: null })),
        },
      })
      .mockResolvedValueOnce({ data: { repositories: [] } }) // no repos
  }

  it('インテグレーションが存在しない場合エラーをスローする', async () => {
    ;(db as AnyMock).query.integrations.findFirst.mockResolvedValueOnce(undefined)

    await expect(scanGitHubIntegration('unknown-id', 'org-1')).rejects.toThrow('not found')
  })

  it('GitHub 以外のインテグレーションタイプはエラーをスローする', async () => {
    ;(db as AnyMock).query.integrations.findFirst.mockResolvedValueOnce({
      ...mockIntegration,
      type: 'gcp',
    })

    await expect(scanGitHubIntegration('integration-1', 'org-1')).rejects.toThrow(
      'not a GitHub integration',
    )
  })

  it('新規シークレットを identity_location として INSERT する', async () => {
    ;(db as AnyMock).query.integrations.findFirst.mockResolvedValueOnce(mockIntegration)
    setupRequestsForSecrets([{ name: 'NEW_SECRET' }])

    const tx = getTx()
    tx._mocks.txFindFirstMock.mockResolvedValueOnce(undefined) // 既存なし

    const result = await scanGitHubIntegration('integration-1', 'org-1')

    expect(result).toEqual({ found: 1, created: 1, updated: 0, deleted: 0 })
    expect(tx.insert).toHaveBeenCalledTimes(1)
  })

  it('既存シークレットを UPDATE（lastSeenAt・rawMetadata 更新）する', async () => {
    ;(db as AnyMock).query.integrations.findFirst.mockResolvedValueOnce(mockIntegration)
    setupRequestsForSecrets([{ name: 'EXISTING' }])

    const tx = getTx()
    tx._mocks.txFindFirstMock.mockResolvedValueOnce({ id: 'loc-1' }) // 既存あり

    const result = await scanGitHubIntegration('integration-1', 'org-1')

    expect(result).toEqual({ found: 1, created: 0, updated: 1, deleted: 0 })
    expect(tx.insert).not.toHaveBeenCalled()
    const setCall = tx._mocks.txSetMock.mock.calls[0][0]
    expect(setCall).toMatchObject({ deletedAt: null })
  })

  it('スキャンで検出されなくなったシークレットを soft-delete する', async () => {
    ;(db as AnyMock).query.integrations.findFirst.mockResolvedValueOnce(mockIntegration)
    setupRequestsForSecrets([{ name: 'CURRENT' }])

    const tx = getTx()
    tx._mocks.txFindFirstMock.mockResolvedValueOnce(undefined) // CURRENT は新規
    tx._mocks.txReturningMock.mockResolvedValueOnce([{ id: 'loc-old' }]) // OLD_SECRET が soft-delete

    const result = await scanGitHubIntegration('integration-1', 'org-1')

    expect(result.deleted).toBe(1)
  })

  it('シークレットが 0 件の場合、既存のすべての location を soft-delete する', async () => {
    ;(db as AnyMock).query.integrations.findFirst.mockResolvedValueOnce(mockIntegration)
    setupRequestsForSecrets([]) // 空

    const tx = getTx()
    tx._mocks.txReturningMock.mockResolvedValueOnce([{ id: 'loc-1' }, { id: 'loc-2' }])

    const result = await scanGitHubIntegration('integration-1', 'org-1')

    expect(result).toEqual({ found: 0, created: 0, updated: 0, deleted: 2 })
  })
})
