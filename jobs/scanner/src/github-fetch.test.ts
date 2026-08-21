import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  fetchOrgSecrets,
  fetchRepoSecrets,
  fetchEnvSecrets,
  fetchDeployKeys,
  logScannerError,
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

  it('複数ページにまたがる org secrets を全件取得する', async () => {
    const page1Secrets = Array.from({ length: 100 }, (_, i) => ({
      name: `SECRET_${i}`, visibility: 'all', created_at: '', updated_at: '', selected_repositories_url: null,
    }))
    const page2Secrets = [
      { name: 'SECRET_100', visibility: 'all', created_at: '', updated_at: '', selected_repositories_url: null },
    ]

    requestMock
      .mockResolvedValueOnce({ data: { secrets: page1Secrets } })
      .mockResolvedValueOnce({ data: { secrets: page2Secrets } })

    const result = await fetchOrgSecrets(makeMockOctokit(), 'my-org')

    expect(result).toHaveLength(101)
    expect(result[0]?.name).toBe('SECRET_0')
    expect(result[100]?.name).toBe('SECRET_100')
    expect(requestMock).toHaveBeenCalledTimes(2)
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

  it('複数ページにまたがる repo secrets を全件取得する', async () => {
    const page1Secrets = Array.from({ length: 100 }, (_, i) => ({
      name: `REPO_SECRET_${i}`, created_at: '', updated_at: '',
    }))
    const page2Secrets = [
      { name: 'REPO_SECRET_100', created_at: '', updated_at: '' },
    ]

    requestMock
      .mockResolvedValueOnce({ data: { secrets: page1Secrets } })
      .mockResolvedValueOnce({ data: { secrets: page2Secrets } })

    const repo = { name: 'my-repo', full_name: 'my-org/my-repo' }
    const result = await fetchRepoSecrets(makeMockOctokit(), 'my-org', repo)

    expect(result).toHaveLength(101)
    expect(result[0]?.name).toBe('REPO_SECRET_0')
    expect(result[100]?.name).toBe('REPO_SECRET_100')
    expect(requestMock).toHaveBeenCalledTimes(2)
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

  it('複数ページにまたがる environments を全件取得する', async () => {
    const page1Envs = Array.from({ length: 100 }, (_, i) => ({ name: `env-${i}` }))
    const page2Envs = [{ name: 'env-100' }]

    requestMock
      .mockResolvedValueOnce({ data: { environments: page1Envs } })
      .mockResolvedValueOnce({ data: { environments: page2Envs } })
    // 各 environment のシークレットは空
    for (let i = 0; i < 101; i++) {
      requestMock.mockResolvedValueOnce({ data: { secrets: [] } })
    }

    const repo = { name: 'my-repo', full_name: 'my-org/my-repo' }
    const result = await fetchEnvSecrets(makeMockOctokit(), 'my-org', repo)

    expect(result).toHaveLength(0)
    // environments 2ページ + secrets 101回
    expect(requestMock).toHaveBeenCalledTimes(103)
  })

  it('複数ページにまたがる env secrets を全件取得する', async () => {
    const page1Secrets = Array.from({ length: 100 }, (_, i) => ({
      name: `ENV_SECRET_${i}`, created_at: '', updated_at: '',
    }))
    const page2Secrets = [
      { name: 'ENV_SECRET_100', created_at: '', updated_at: '' },
    ]

    requestMock
      .mockResolvedValueOnce({ data: { environments: [{ name: 'production' }] } })
      .mockResolvedValueOnce({ data: { secrets: page1Secrets } })
      .mockResolvedValueOnce({ data: { secrets: page2Secrets } })

    const repo = { name: 'my-repo', full_name: 'my-org/my-repo' }
    const result = await fetchEnvSecrets(makeMockOctokit(), 'my-org', repo)

    expect(result).toHaveLength(101)
    expect(result[0]?.name).toBe('ENV_SECRET_0')
    expect(result[100]?.name).toBe('ENV_SECRET_100')
    expect(requestMock).toHaveBeenCalledTimes(3)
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

  it('deploy key を DiscoveredDeployKey 形式に変換して返す', async () => {
    requestMock.mockResolvedValueOnce({
      data: [
        { id: 101, title: 'CI Deploy Key', read_only: true, created_at: '2024-01-01', verified: true },
      ],
    })

    const repo = { name: 'my-repo', full_name: 'my-org/my-repo' }
    const result = await fetchDeployKeys(makeMockOctokit(), 'my-org', repo)

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      keyTitle: 'CI Deploy Key',
      repoPath: 'my-org/my-repo',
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
    expect(result[0]?.keyTitle).toBe('key-0')
    expect(result[100]?.keyTitle).toBe('key-100')
    expect(requestMock).toHaveBeenCalledTimes(2)
  })

  it('API エラー時は空配列を返す', async () => {
    requestMock.mockRejectedValueOnce(new Error('404 Not Found'))

    const result = await fetchDeployKeys(makeMockOctokit(), 'my-org', { name: 'r', full_name: 'o/r' })
    expect(result).toEqual([])
  })
})

describe('logScannerError', () => {
  beforeEach(() => vi.clearAllMocks())

  it('403 エラーは console.warn で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('Forbidden'), { status: 403 })
    logScannerError('fetching secrets', err)

    expect(warnSpy).toHaveBeenCalledOnce()
    expect(warnSpy.mock.calls[0]?.[0]).toContain('Permission error (code 403)')
    expect(errorSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('404 エラーは console.warn で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('Not Found'), { status: 404 })
    logScannerError('fetching secrets', err)

    expect(warnSpy).toHaveBeenCalledOnce()
    expect(warnSpy.mock.calls[0]?.[0]).toContain('Permission error (code 404)')
    expect(errorSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('500 エラーは console.error で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('Internal Server Error'), { status: 500 })
    logScannerError('fetching secrets', err)

    expect(errorSpy).toHaveBeenCalledOnce()
    expect(errorSpy.mock.calls[0]?.[0]).toContain('Error (code 500)')
    expect(warnSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('AWS SDK の AccessDeniedException は console.warn で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    // AWS SDK v3 の例外は status / 数値 code を持たず $metadata に HTTP ステータスが入る
    const err = Object.assign(new Error('User is not authorized to perform: secretsmanager:ListSecrets'), {
      name: 'AccessDeniedException',
      $metadata: { httpStatusCode: 403, requestId: 'req-1' },
    })
    logScannerError('fetching Secrets Manager secrets', err)

    expect(warnSpy).toHaveBeenCalledOnce()
    expect(warnSpy.mock.calls[0]?.[0]).toContain('Permission error (code 403)')
    expect(errorSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('AWS SDK のスロットリングは console.error で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('Rate exceeded'), {
      name: 'ThrottlingException',
      $metadata: { httpStatusCode: 429 },
    })
    logScannerError('fetching IAM access keys', err)

    expect(errorSpy).toHaveBeenCalledOnce()
    expect(errorSpy.mock.calls[0]?.[0]).toContain('Error (code 429)')
    expect(warnSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('$metadata に httpStatusCode がない場合は従来どおり分類を続ける', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('Network failure'), { $metadata: { attempts: 3 } })
    logScannerError('fetching IAM users', err)

    expect(errorSpy).toHaveBeenCalledOnce()
    expect(errorSpy.mock.calls[0]?.[0]).toContain('Unexpected error')

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('gRPC PERMISSION_DENIED (code 7) は console.warn で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('PERMISSION_DENIED'), { code: 7 })
    logScannerError('fetching secrets', err)

    expect(warnSpy).toHaveBeenCalledOnce()
    expect(warnSpy.mock.calls[0]?.[0]).toContain('Permission error (code 7)')
    expect(errorSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('gRPC UNAUTHENTICATED (code 16) は console.warn で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('UNAUTHENTICATED'), { code: 16 })
    logScannerError('fetching secrets', err)

    expect(warnSpy).toHaveBeenCalledOnce()
    expect(warnSpy.mock.calls[0]?.[0]).toContain('Permission error (code 16)')
    expect(errorSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('gRPC UNAVAILABLE (code 14) は console.error で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const err = Object.assign(new Error('UNAVAILABLE'), { code: 14 })
    logScannerError('fetching secrets', err)

    expect(errorSpy).toHaveBeenCalledOnce()
    expect(errorSpy.mock.calls[0]?.[0]).toContain('Error (code 14)')
    expect(warnSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })

  it('HTTP ステータスも gRPC コードも持たないエラーは console.error で出力する', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    logScannerError('fetching secrets', new Error('Network timeout'))

    expect(errorSpy).toHaveBeenCalledOnce()
    expect(errorSpy.mock.calls[0]?.[0]).toContain('Unexpected error')
    expect(warnSpy).not.toHaveBeenCalled()

    warnSpy.mockRestore()
    errorSpy.mockRestore()
  })
})
