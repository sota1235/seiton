import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  fetchOrgSecrets,
  fetchRepoSecrets,
  fetchEnvSecrets,
  fetchDeployKeys,
  type InstallationOctokit,
} from './github-fetch'

const requestMock = vi.fn()

function makeMockOctokit(): InstallationOctokit {
  return { request: requestMock } as unknown as InstallationOctokit
}

describe('fetchOrgSecrets', () => {
  beforeEach(() => vi.clearAllMocks())

  it('org secrets を DiscoveredSecret 形式に変換して返す', async () => {
    requestMock.mockResolvedValueOnce({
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
    requestMock.mockRejectedValueOnce(new Error('403 Forbidden'))

    const result = await fetchOrgSecrets(makeMockOctokit(), 'my-org')
    expect(result).toEqual([])
  })
})

describe('fetchRepoSecrets', () => {
  beforeEach(() => vi.clearAllMocks())

  it('repo secrets を DiscoveredSecret 形式に変換して返す', async () => {
    requestMock.mockResolvedValueOnce({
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
    requestMock.mockRejectedValueOnce(new Error('404 Not Found'))

    const result = await fetchRepoSecrets(makeMockOctokit(), 'my-org', { name: 'r', full_name: 'o/r' })
    expect(result).toEqual([])
  })
})

describe('fetchEnvSecrets', () => {
  beforeEach(() => vi.clearAllMocks())

  it('環境シークレットを DiscoveredSecret 形式に変換して返す', async () => {
    requestMock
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
    requestMock.mockRejectedValueOnce(new Error('403 Forbidden'))

    const result = await fetchEnvSecrets(makeMockOctokit(), 'my-org', { name: 'r', full_name: 'o/r' })
    expect(result).toEqual([])
  })

  it('特定環境のシークレット取得エラーは他の環境をスキップせず続行する', async () => {
    requestMock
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

describe('fetchDeployKeys', () => {
  beforeEach(() => vi.clearAllMocks())

  it('deploy key を DiscoveredSecret 形式に変換して返す', async () => {
    requestMock.mockResolvedValueOnce({
      data: [
        { id: 101, title: 'CI Deploy Key', read_only: true, created_at: '2024-01-01', verified: true },
      ],
    })

    const repo = { name: 'my-repo', full_name: 'my-org/my-repo' }
    const result = await fetchDeployKeys(makeMockOctokit(), 'my-org', repo)

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      name: 'CI Deploy Key',
      path: 'my-org/my-repo',
      locationType: 'github_deploy_key',
      rawMetadata: expect.objectContaining({
        id: 101,
        title: 'CI Deploy Key',
        read_only: true,
        created_at: '2024-01-01',
        verified: true,
      }),
    })
  })

  it('複数ページにまたがる deploy key を全件取得する', async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => ({
      id: i, title: `key-${i}`, read_only: true, created_at: '2024-01-01', verified: true,
    }))
    const page2 = [
      { id: 100, title: 'key-100', read_only: false, created_at: '2024-02-01', verified: true },
    ]

    requestMock
      .mockResolvedValueOnce({ data: page1 })
      .mockResolvedValueOnce({ data: page2 })

    const repo = { name: 'my-repo', full_name: 'my-org/my-repo' }
    const result = await fetchDeployKeys(makeMockOctokit(), 'my-org', repo)

    expect(result).toHaveLength(101)
    expect(result[0]?.name).toBe('key-0')
    expect(result[100]?.name).toBe('key-100')
    expect(requestMock).toHaveBeenCalledTimes(2)
  })

  it('API エラー時は空配列を返す', async () => {
    requestMock.mockRejectedValueOnce(new Error('404 Not Found'))

    const result = await fetchDeployKeys(makeMockOctokit(), 'my-org', { name: 'r', full_name: 'o/r' })
    expect(result).toEqual([])
  })
})
