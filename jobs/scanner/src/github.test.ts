import { createScanLogCollector } from './scan-log-collector'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

// vi.hoisted でモック変数をホイスト前に定義
const mocks = vi.hoisted(() => {
  const request = vi.fn()
  const getInstallationOctokit = vi.fn().mockResolvedValue({ request })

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
  const readGitHubCredentialMock = vi.fn()

  // credential-config-service モック
  const resolveServiceKeyTypeMock = vi.fn()
  const autoActivateForIntegrationMock = vi.fn().mockResolvedValue(null)

  // location-config-service モック
  const resolveLocationTypeMock = vi.fn()

  return {
    request,
    getInstallationOctokit,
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
    readGitHubCredentialMock,
    resolveServiceKeyTypeMock,
    autoActivateForIntegrationMock,
    resolveLocationTypeMock,
  }
})

// @octokit/app モック — prototype に設定することで new App() が動作する
vi.mock('@octokit/app', () => {
  function App(this: Record<string, unknown>) {
    this.getInstallationOctokit = mocks.getInstallationOctokit
  }
  return { App }
})

// credentials-db モック
vi.mock('@seiton/credentials-db/reader', () => ({
  readGitHubCredential: mocks.readGitHubCredentialMock,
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

import {
  MAX_RATE_LIMIT_WAIT_SECONDS,
  createOctokit,
  discoverSecrets,
  scanGitHubIntegration,
  shouldRetryAfterRateLimit,
} from './github'
import { App } from '@octokit/app'
import { generateKeyPairSync } from 'node:crypto'

// GitHub からダウンロードした .pem と同じ PKCS#1 形式のテスト鍵。
// createOctokit は秘密鍵をパースするため、ダミー文字列では代用できない
const { privateKey: testKeyObject } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pkcs1Pem = testKeyObject.export({ type: 'pkcs1', format: 'pem' }) as string

describe('createOctokit', () => {
  beforeEach(() => vi.clearAllMocks())

  it('正常な秘密鍵で App を生成できる', () => {
    expect(() => createOctokit({ appId: '1', privateKey: pkcs1Pem })).not.toThrow()
  })

  it('保存済みの壊れた秘密鍵（改行がスペース化）を修復して App を生成する', () => {
    // staging で DECODER routines::unsupported を引き起こしたパターン。
    // 保存時のバリデーション導入前に保存された鍵をスキャン時に救済する
    expect(() =>
      createOctokit({ appId: '1', privateKey: pkcs1Pem.replace(/\n/g, ' ') }),
    ).not.toThrow()
  })

  it('修復できない秘密鍵は原因の分かるエラーで落とす', () => {
    expect(() => createOctokit({ appId: '1', privateKey: 'broken-key' })).toThrow(
      /秘密鍵をパースできませんでした/,
    )
  })
})

describe('shouldRetryAfterRateLimit', () => {
  it('短い待ちで解除されるなら、上限回数まで再試行する', () => {
    expect(shouldRetryAfterRateLimit(30, 0, 2)).toBe(true)
    expect(shouldRetryAfterRateLimit(MAX_RATE_LIMIT_WAIT_SECONDS, 1, 2)).toBe(true)
  })

  it('再試行の上限回数に達したら再試行しない', () => {
    expect(shouldRetryAfterRateLimit(30, 2, 2)).toBe(false)
    expect(shouldRetryAfterRateLimit(30, 1, 1)).toBe(false)
  })

  it('解除まで長く待つ必要があるときは再試行しない（スキャンを待たせ続けないため）', () => {
    expect(shouldRetryAfterRateLimit(MAX_RATE_LIMIT_WAIT_SECONDS + 1, 0, 2)).toBe(false)
    // primary rate limit の解除待ちは最長 1 時間
    expect(shouldRetryAfterRateLimit(3600, 0, 2)).toBe(false)
  })
})

describe('discoverSecrets', () => {
  beforeEach(() => vi.clearAllMocks())

  it('org・repo・env のシークレットと deploy key を分離して返す', async () => {
    mocks.getInstallationOctokit.mockResolvedValueOnce({ request: mocks.request })
    mocks.request
      .mockResolvedValueOnce({ data: { secrets: [{ name: 'ORG_S', visibility: 'all', created_at: '', updated_at: '', selected_repositories_url: null }] } })
      .mockResolvedValueOnce({ data: { repositories: [{ name: 'repo1', full_name: 'org/repo1' }] } })
      .mockResolvedValueOnce({ data: { secrets: [{ name: 'REPO_S', created_at: '', updated_at: '' }] } })
      .mockResolvedValueOnce({ data: { environments: [] } })
      .mockResolvedValueOnce({ data: [{ id: 1, title: 'deploy-key-1', read_only: true, created_at: '2024-01-01', verified: true }] })

    const app = new App({ appId: 'x', privateKey: 'x' }) as any
    const result = await discoverSecrets(app, 123, 'my-org')

    expect(result.secrets).toHaveLength(2)
    expect(result.secrets.map((s) => s.name)).toEqual(expect.arrayContaining(['ORG_S', 'REPO_S']))
    expect(result.deployKeys).toHaveLength(1)
    expect(result.deployKeys[0]?.keyTitle).toBe('deploy-key-1')
  })

  it('100件超のリポジトリをページネーションで全件取得する', async () => {
    mocks.getInstallationOctokit.mockResolvedValueOnce({ request: mocks.request })

    // org secrets（空）
    mocks.request.mockResolvedValueOnce({ data: { secrets: [] } })

    // リポジトリ一覧: 100件 + 1件
    const page1Repos = Array.from({ length: 100 }, (_, i) => ({
      name: `repo-${i}`, full_name: `my-org/repo-${i}`,
    }))
    const page2Repos = [{ name: 'repo-100', full_name: 'my-org/repo-100' }]
    mocks.request
      .mockResolvedValueOnce({ data: { repositories: page1Repos } })
      .mockResolvedValueOnce({ data: { repositories: page2Repos } })

    // 各リポジトリの repo secrets, env secrets, deploy keys（すべて空）
    for (let i = 0; i < 101; i++) {
      mocks.request
        .mockResolvedValueOnce({ data: { secrets: [] } })    // repo secrets
        .mockResolvedValueOnce({ data: { environments: [] } }) // env secrets
        .mockResolvedValueOnce({ data: [] })                   // deploy keys
    }

    const app = new App({ appId: 'x', privateKey: 'x' }) as any
    const result = await discoverSecrets(app, 123, 'my-org')

    // シークレットはすべて空なので 0 件
    expect(result.secrets).toHaveLength(0)
    expect(result.deployKeys).toHaveLength(0)
    // org secrets(1) + repos page1(1) + repos page2(1) + per-repo(101 * 3) = 306
    expect(mocks.request).toHaveBeenCalledTimes(306)
  })

  it('Organization Secret の取得に失敗しても続行し、失敗したことを呼び出し側へ伝える', async () => {
    mocks.getInstallationOctokit.mockResolvedValueOnce({ request: mocks.request })
    mocks.request
      .mockRejectedValueOnce(Object.assign(new Error('Resource not accessible by integration'), { status: 403 }))
      .mockResolvedValueOnce({ data: { repositories: [{ name: 'repo1', full_name: 'org/repo1' }] } })
      .mockResolvedValueOnce({ data: { secrets: [{ name: 'REPO_S', created_at: '', updated_at: '' }] } })
      .mockResolvedValueOnce({ data: { environments: [] } })
      .mockResolvedValueOnce({ data: [] })

    const app = new App({ appId: 'x', privateKey: 'x' }) as any
    const result = await discoverSecrets(app, 123, 'my-org')

    expect(result.orgSecretsFetchFailed).toBe(true)
    expect(result.secrets.map((s) => s.name)).toEqual(['REPO_S'])
  })

  it('Organization Secret を取得できた場合は失敗として扱わない', async () => {
    mocks.getInstallationOctokit.mockResolvedValueOnce({ request: mocks.request })
    mocks.request
      .mockResolvedValueOnce({ data: { secrets: [] } })
      .mockResolvedValueOnce({ data: { repositories: [] } })

    const app = new App({ appId: 'x', privateKey: 'x' }) as any
    const result = await discoverSecrets(app, 123, 'my-org')

    expect(result.orgSecretsFetchFailed).toBe(false)
  })

  it('リポジトリ一覧の取得エラー時は DB を触らずに中止する（0 件と区別できないため）', async () => {
    mocks.getInstallationOctokit.mockResolvedValueOnce({ request: mocks.request })
    mocks.request
      .mockResolvedValueOnce({ data: { secrets: [{ name: 'ORG_S', visibility: 'all', created_at: '', updated_at: '', selected_repositories_url: null }] } })
      .mockRejectedValueOnce(new Error('403'))

    const app = new App({ appId: 'x', privateKey: 'x' }) as any
    await expect(discoverSecrets(app, 123, 'my-org')).rejects.toThrow(
      'Failed to list installation repositories',
    )
  })
})

describe('scanGitHubIntegration', () => {
  const mockIntegration = {
    id: 'integration-1',
    organizationId: 'org-1',
    type: 'github' as const,
    config: { installationId: 123 },
    displayName: 'Test GitHub',
  }

  const mockGitHubConfig = {
    method: 'private_key' as const,
    appId: 'test-app-id',
    privateKey: pkcs1Pem,
    installationId: 123,
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.readGitHubCredentialMock.mockResolvedValue({
      type: 'github',
      appId: mockGitHubConfig.appId,
      privateKey: mockGitHubConfig.privateKey,
      installationId: mockGitHubConfig.installationId,
      method: mockGitHubConfig.method,
    })
    mocks.getInstallationOctokit.mockResolvedValue({ request: mocks.request })
    mocks.resolveServiceKeyTypeMock.mockResolvedValue({ serviceId: 'svc-gh', keyTypeId: 'kt-deploy-key' })
    mocks.resolveLocationTypeMock.mockResolvedValue({ serviceId: 'lsvc-gh', typeId: 'ltype-gh' })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  function setupFetchOrgName() {
    // fetchOrgName は getInstallationOctokit を呼び、GET /app/installations/{id} を呼ぶ
    mocks.request.mockResolvedValueOnce({
      data: { account: { login: 'test-org' } },
    })
  }

  function setupRequestsForSecrets(secrets: Array<{ name: string }>) {
    mocks.request
      .mockResolvedValueOnce({
        data: {
          secrets: secrets.map((s) => ({ name: s.name, visibility: 'all', created_at: '', updated_at: '', selected_repositories_url: null })),
        },
      })
      .mockResolvedValueOnce({ data: { repositories: [] } })
  }

  it('GitHub integration が未設定の場合エラーをスローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.readGitHubCredentialMock.mockResolvedValue(null)

    await expect(scanGitHubIntegration('integration-1', 'org-1', createScanLogCollector())).rejects.toThrow('not configured')
  })

  it('インテグレーションが存在しない場合エラーをスローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(undefined)

    await expect(scanGitHubIntegration('unknown-id', 'org-1', createScanLogCollector())).rejects.toThrow('not found')
  })

  it('GitHub 以外のインテグレーションタイプはエラーをスローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      ...mockIntegration,
      type: 'gcp',
    })

    await expect(scanGitHubIntegration('integration-1', 'org-1', createScanLogCollector())).rejects.toThrow(
      'not a GitHub integration',
    )
  })

  it('新規シークレットを identity_location として INSERT する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupFetchOrgName()
    setupRequestsForSecrets([{ name: 'NEW_SECRET' }])
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)

    const result = await scanGitHubIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result).toMatchObject({ found: 1, created: 1, updated: 0, deleted: 0, deployKeysCreated: 0 })
    // リソース種別ごとの内訳（scan_logs.summary）を返す
    expect(result.summary).toEqual([
      { resource: 'github_secrets', found: 1, created: 1, updated: 0, deleted: 0 },
      { resource: 'github_deploy_keys', found: 0, credentialsCreated: 0 },
    ])
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(1)
    expect(mocks.txValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'test-org',
        configUrl: 'https://github.com/organizations/test-org/settings/secrets/actions',
      }),
    )
  })

  it('locationType が解決できない場合は INSERT せず、soft-delete の対象にもしない', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupFetchOrgName()
    setupRequestsForSecrets([{ name: 'UNRESOLVED' }])
    mocks.resolveLocationTypeMock.mockResolvedValue(null)

    const result = await scanGitHubIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.created).toBe(0)
    expect(mocks.txInsertMock).not.toHaveBeenCalled()
    // identifier は seen に含まれるため、既存 location の soft-delete 条件（notInArray）から除外される
    expect(result.deleted).toBe(0)
  })

  it('既存シークレットを UPDATE（lastSeenAt・rawMetadata 更新）する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupFetchOrgName()
    setupRequestsForSecrets([{ name: 'EXISTING' }])
    mocks.txFindFirstMock.mockResolvedValueOnce({ id: 'loc-1' })

    const result = await scanGitHubIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result).toMatchObject({ found: 1, created: 0, updated: 1, deleted: 0, deployKeysCreated: 0 })
    expect(mocks.txInsertMock).not.toHaveBeenCalled()
    const setCall = mocks.txSetMock.mock.calls[0]?.[0]
    expect(setCall).toMatchObject({ archivedAt: null })
  })

  it('既存シークレットの UPDATE でも configUrl を書き込む（未設定レコードのバックフィル）', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupFetchOrgName()
    setupRequestsForSecrets([{ name: 'EXISTING' }])
    mocks.txFindFirstMock.mockResolvedValueOnce({ id: 'loc-1', configUrl: null })

    await scanGitHubIntegration('integration-1', 'org-1', createScanLogCollector())

    const setCall = mocks.txSetMock.mock.calls[0]?.[0]
    expect(setCall).toMatchObject({
      configUrl: 'https://github.com/organizations/test-org/settings/secrets/actions',
    })
  })

  it('スキャンで検出されなくなったシークレットを soft-delete する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupFetchOrgName()
    setupRequestsForSecrets([{ name: 'CURRENT' }])
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)
    mocks.txReturningMock.mockResolvedValueOnce([{ id: 'loc-old' }])

    const result = await scanGitHubIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.deleted).toBe(1)
    const softDeleteSetCall = mocks.txSetMock.mock.calls.at(-1)?.[0]
    expect(softDeleteSetCall).toMatchObject({ archivedAt: expect.any(Date) })
  })

  it('シークレットが 0 件の場合、既存のすべての location を soft-delete する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupFetchOrgName()
    setupRequestsForSecrets([])
    mocks.txReturningMock.mockResolvedValueOnce([{ id: 'loc-1' }, { id: 'loc-2' }])

    const result = await scanGitHubIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result).toMatchObject({ found: 0, created: 0, updated: 0, deleted: 2, deployKeysCreated: 0 })
  })

  it('deploy key 検出時に Credential が作成される（Location・Link は作成しない）', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupFetchOrgName()

    // org secrets: なし、repos: 1つ（deploy key あり）
    mocks.request
      .mockResolvedValueOnce({ data: { secrets: [] } }) // org secrets
      .mockResolvedValueOnce({ data: { repositories: [{ name: 'repo1', full_name: 'test-org/repo1' }] } }) // repos
      .mockResolvedValueOnce({ data: { secrets: [] } }) // repo secrets
      .mockResolvedValueOnce({ data: { environments: [] } }) // env secrets
      .mockResolvedValueOnce({ data: [{ id: 42, title: 'CI Key', read_only: true, created_at: '2024-01-01', verified: true }] }) // deploy keys

    // Credential findFirst → 存在しない
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)

    const result = await scanGitHubIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.deployKeysCreated).toBe(1)
    // Credential のみ 1 insert
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(1)
    const credentialValues = mocks.txValuesMock.mock.calls[0]?.[0]
    expect(credentialValues).toMatchObject({
      // 名前は作成時にリポジトリとキーのタイトルから自動生成する
      name: 'test-org/repo1: CI Key',
      configUrl: 'https://github.com/test-org/repo1/settings/keys/42',
    })
  })

  it('同じ deploy key の2回目のスキャンでは credential が重複作成されない', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupFetchOrgName()

    mocks.request
      .mockResolvedValueOnce({ data: { secrets: [] } })
      .mockResolvedValueOnce({ data: { repositories: [{ name: 'repo1', full_name: 'test-org/repo1' }] } })
      .mockResolvedValueOnce({ data: { secrets: [] } })
      .mockResolvedValueOnce({ data: { environments: [] } })
      .mockResolvedValueOnce({ data: [{ id: 42, title: 'CI Key', read_only: true, created_at: '2024-01-01', verified: true }] })

    // Credential findFirst → 既存
    mocks.txCredentialFindFirstMock.mockResolvedValue({ id: 'sub-existing' })

    const result = await scanGitHubIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.deployKeysCreated).toBe(0)
    expect(mocks.txInsertMock).not.toHaveBeenCalled()
  })

  it('複数の deploy key が同じリポジトリに紐づく場合でも、それぞれ Credential が作成される', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupFetchOrgName()

    mocks.request
      .mockResolvedValueOnce({ data: { secrets: [] } })
      .mockResolvedValueOnce({ data: { repositories: [{ name: 'repo1', full_name: 'test-org/repo1' }] } })
      .mockResolvedValueOnce({ data: { secrets: [] } })
      .mockResolvedValueOnce({ data: { environments: [] } })
      .mockResolvedValueOnce({ data: [
        { id: 42, title: 'CI Key', read_only: true, created_at: '2024-01-01', verified: true },
        { id: 43, title: 'CD Key', read_only: false, created_at: '2024-01-02', verified: true },
      ] })

    // Credential findFirst → 存在しない
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)

    const result = await scanGitHubIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.deployKeysCreated).toBe(2)
    // Credential 2 のみ
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(2)
  })
})
