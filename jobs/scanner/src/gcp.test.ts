import { generateKeyPairSync } from 'node:crypto'
import { createScanLogCollector } from './scan-log-collector'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mocks = vi.hoisted(() => {
  const applyOwnerLabels = vi.fn()
  // GCP クライアントモック
  const listSecretsAsyncMock = vi.fn()
  const saListMock = vi.fn()
  const saKeysListMock = vi.fn()
  const apiKeysListMock = vi.fn()
  const listProjectsAsyncMock = vi.fn()
  const listFoldersAsyncMock = vi.fn()
  const getProjectMock = vi.fn()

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
  const readGCPCredentialMock = vi.fn()

  // キーレス連携の source credentials（ADC）モック
  const resolveGCPSourceAuthClientMock = vi.fn()

  // credential-config-service モック
  const resolveServiceKeyTypeMock = vi.fn()
  const autoActivateForIntegrationMock = vi.fn().mockResolvedValue(null)
  const resolveLocationTypeMock = vi.fn()
  const isTenantServiceAccountOwnedByMock = vi.fn()

  return {
    applyOwnerLabels,
    listSecretsAsyncMock,
    saListMock,
    saKeysListMock,
    apiKeysListMock,
    listProjectsAsyncMock,
    listFoldersAsyncMock,
    getProjectMock,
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
    readGCPCredentialMock,
    resolveGCPSourceAuthClientMock,
    resolveServiceKeyTypeMock,
    autoActivateForIntegrationMock,
    resolveLocationTypeMock,
    isTenantServiceAccountOwnedByMock,
  }
})

// Google Cloud SDK モック
vi.mock('@google-cloud/secret-manager', () => {
  function SecretManagerServiceClient(this: Record<string, unknown>) {
    this.listSecretsAsync = mocks.listSecretsAsyncMock
  }
  return { SecretManagerServiceClient }
})

vi.mock('@google-cloud/resource-manager', () => {
  function ProjectsClient(this: Record<string, unknown>) {
    this.listProjectsAsync = mocks.listProjectsAsyncMock
    this.getProject = mocks.getProjectMock
  }
  function FoldersClient(this: Record<string, unknown>) {
    this.listFoldersAsync = mocks.listFoldersAsyncMock
  }
  return { ProjectsClient, FoldersClient }
})

vi.mock('@googleapis/iam', () => ({
  iam: vi.fn(() => ({
    projects: {
      serviceAccounts: {
        list: mocks.saListMock,
        keys: { list: mocks.saKeysListMock },
      },
    },
  })),
  auth: {
    GoogleAuth: function GoogleAuth(this: Record<string, unknown>) {
      this.scopes = []
    },
  },
}))

vi.mock('@googleapis/apikeys', () => ({
  apikeys: vi.fn(() => ({
    projects: {
      locations: {
        keys: { list: mocks.apiKeysListMock },
      },
    },
  })),
  auth: {
    GoogleAuth: function GoogleAuth(this: Record<string, unknown>) {
      this.scopes = []
    },
  },
}))

// credentials-db モック
vi.mock('@seiton/credentials-db/reader', () => ({
  readGCPCredential: mocks.readGCPCredentialMock,
}))

// キーレス連携（impersonation）の source credentials 解決モック。
// 実装は ADC（メタデータサーバ / gcloud）に依存するため、それだけを差し替える
vi.mock('./gcp-source-auth', async (importActual) => ({
  ...(await importActual<typeof import('./gcp-source-auth')>()),
  resolveGCPSourceAuthClient: mocks.resolveGCPSourceAuthClientMock,
}))

// 実 DB で確かめる（location-owners.integration.test.ts）
vi.mock('./location-owners', () => ({
  applyOwnerLabels: mocks.applyOwnerLabels,
  loadOwnerDirectory: vi.fn(),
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
    isTenantServiceAccountOwnedBy: mocks.isTenantServiceAccountOwnedByMock,
  }
})

import { discoverGCPResources, scanGCPIntegration, isFirebaseAutoCreatedAPIKey, toGCPAuthConfig } from './gcp'

describe('toGCPAuthConfig', () => {
  it('authMethod 欠落の既存レコードはキー方式として扱う（後方互換）', () => {
    expect(
      toGCPAuthConfig({
        type: 'gcp',
        serviceAccountKeyJson: '{"private_key":"x"}',
        organizationId: null,
        projectId: 'p',
      }),
    ).toEqual({ authMethod: 'service_account_key', serviceAccountKeyJson: '{"private_key":"x"}' })
  })

  it('authMethod: service_account_key を明示したレコードもキー方式として扱う', () => {
    expect(
      toGCPAuthConfig({
        type: 'gcp',
        authMethod: 'service_account_key',
        serviceAccountKeyJson: '{"private_key":"x"}',
        organizationId: null,
        projectId: 'p',
      }),
    ).toEqual({ authMethod: 'service_account_key', serviceAccountKeyJson: '{"private_key":"x"}' })
  })

  it('impersonation レコードはテナント SA のメールアドレスを引き継ぐ', () => {
    expect(
      toGCPAuthConfig({
        type: 'gcp',
        authMethod: 'impersonation',
        serviceAccountEmail: 'tenant-abc@seiton-agents.iam.gserviceaccount.com',
        organizationId: 'org-numeric-id',
        projectId: null,
      }),
    ).toEqual({
      authMethod: 'impersonation',
      serviceAccountEmail: 'tenant-abc@seiton-agents.iam.gserviceaccount.com',
    })
  })
})

describe('isFirebaseAutoCreatedAPIKey', () => {
  const baseKey = { keyId: 'key-1', projectId: 'proj', rawMetadata: {} }

  it.each([
    'Browser key (auto created by Firebase)',
    'Android key (auto created by Firebase)',
    'iOS key (auto created by Firebase)',
    'Server key (auto created by Firebase)',
    'Browser key (auto created by Google Service)',
    'Android key (auto created by Google Service)',
    'iOS key (auto created by Google Service)',
    'Server key (auto created by Google Service)',
  ])('"%s" を自動作成キーと判定する', (displayName) => {
    expect(isFirebaseAutoCreatedAPIKey({ ...baseKey, displayName })).toBe(true)
  })

  it.each([
    'My Custom API Key',
    'Browser key',
    'auto created by Firebase',
    '(auto created by Firebase)',
    'Browser key (auto created by Firebase) extra',
  ])('"%s" を Firebase 自動作成キーと判定しない', (displayName) => {
    expect(isFirebaseAutoCreatedAPIKey({ ...baseKey, displayName })).toBe(false)
  })

  it('displayName が null の場合は false を返す', () => {
    expect(isFirebaseAutoCreatedAPIKey({ ...baseKey, displayName: null })).toBe(false)
  })
})

describe('discoverGCPResources', () => {
  beforeEach(() => vi.clearAllMocks())

  it('Secret Manager シークレット・SA キー・API Key を並列探索して返す', async () => {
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
              accounts: [{ email: 'sa@proj.iam.gserviceaccount.com', displayName: 'SA', uniqueId: '101308040572104320377' }],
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

    // API Keys モック
    const apiKeysMock = {
      projects: {
        locations: {
          keys: {
            list: vi.fn().mockResolvedValueOnce({
              data: {
                keys: [{
                  name: 'projects/my-project/locations/global/keys/api-key-1',
                  uid: 'api-key-1',
                  displayName: 'My API Key',
                }],
                nextPageToken: null,
              },
            }),
          },
        },
      },
    }

    const result = await discoverGCPResources(
      secretManagerMock as any,
      iamMock as any,
      apiKeysMock as any,
      ['my-project'],
    )

    expect(result.secrets).toHaveLength(1)
    expect(result.secrets[0]?.name).toBe('MY_SECRET')
    expect(result.serviceAccountKeys).toHaveLength(1)
    expect(result.serviceAccountKeys[0]?.keyId).toBe('key-1')
    expect(result.apiKeys).toHaveLength(1)
    expect(result.apiKeys[0]?.keyId).toBe('api-key-1')
  })

  it('取得に失敗したプロジェクトを、種別ごとに返す', async () => {
    const failFor = (projectId: string, data: object) =>
      vi.fn(async ({ name, parent }: { name?: string; parent?: string }) => {
        if ((name ?? parent)!.startsWith(`projects/${projectId}`)) throw new Error('API is disabled')
        return { data }
      })
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const result = await discoverGCPResources(
      { listSecretsAsync: vi.fn(() => (async function* () {})()) } as any,
      { projects: { serviceAccounts: { list: failFor('no-iam', { accounts: [] }), keys: { list: vi.fn() } } } } as any,
      { projects: { locations: { keys: { list: failFor('no-api-keys', { keys: [] }) } } } } as any,
      ['ok', 'no-iam', 'no-api-keys'],
    )

    expect(result.serviceAccountKeyFailedProjectIds).toEqual(['no-iam'])
    expect(result.apiKeyFailedProjectIds).toEqual(['no-api-keys'])
    expect(result.allFetchesFailed).toBe(false)
  })
})

describe('scanGCPIntegration', () => {
  const mockIntegration = {
    id: 'integration-1',
    organizationId: 'org-1',
    type: 'gcp' as const,
    config: {},
    displayName: 'Test Google Cloud',
  }

  // createGCPClients が private_key をパースするため、テストでも実際に鍵を生成する
  const { privateKey: testPrivateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' },
  })

  const mockGCPConfig = {
    organizationId: null as string | null,
    projectId: 'test-project' as string | null,
    serviceAccountKeyJson: JSON.stringify({
      type: 'service_account',
      project_id: 'test-project',
      private_key_id: 'key-id',
      private_key: testPrivateKey,
      client_email: 'sa@test-project.iam.gserviceaccount.com',
      client_id: '123',
    }),
  }

  beforeEach(() => {
    vi.clearAllMocks()
    // フォルダなしがデフォルト（組織スキャンのテストは組織直下のプロジェクトのみを想定）
    mocks.listFoldersAsyncMock.mockImplementation(() => (async function* () {})())
    mocks.readGCPCredentialMock.mockResolvedValue({
      type: 'gcp',
      serviceAccountKeyJson: mockGCPConfig.serviceAccountKeyJson,
      organizationId: mockGCPConfig.organizationId,
      projectId: mockGCPConfig.projectId,
    })
    mocks.resolveServiceKeyTypeMock.mockResolvedValue({ serviceId: 'svc-gcp', keyTypeId: 'kt-sa-key' })
    mocks.resolveLocationTypeMock.mockResolvedValue({ serviceId: 'lsvc-gcp', typeId: 'ltype-gcp-sm' })
    mocks.isTenantServiceAccountOwnedByMock.mockResolvedValue(true)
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
    // API Keys: 空
    mocks.apiKeysListMock.mockResolvedValueOnce({
      data: { keys: [], nextPageToken: null },
    })
  }

  function setupSecretsDiscovery(secrets: Array<{ name: string; labels?: Record<string, string>; annotations?: Record<string, string> }>) {
    mocks.listSecretsAsyncMock.mockReturnValue((async function* () {
      for (const s of secrets) {
        yield {
          name: `projects/test-project/secrets/${s.name}`,
          createTime: { seconds: 1704067200 },
          labels: s.labels ?? {},
          annotations: s.annotations ?? {},
          replication: null,
        }
      }
    })())
    // SA なし
    mocks.saListMock.mockResolvedValueOnce({
      data: { accounts: [], nextPageToken: null },
    })
    // API Keys: 空
    mocks.apiKeysListMock.mockResolvedValueOnce({
      data: { keys: [], nextPageToken: null },
    })
  }

  function setupSAKeysDiscovery(saEmail: string, keys: Array<{ keyId: string; disabled?: boolean | undefined }>) {
    // Secret Manager: 空
    mocks.listSecretsAsyncMock.mockReturnValue((async function* () {
      // no secrets
    })())
    // SA 一覧
    mocks.saListMock.mockResolvedValueOnce({
      data: {
        accounts: [{ email: saEmail, displayName: 'Test SA', uniqueId: '101308040572104320377' }],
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
          disabled: k.disabled,
        })),
      },
    })
    // API Keys: 空
    mocks.apiKeysListMock.mockResolvedValueOnce({
      data: { keys: [], nextPageToken: null },
    })
  }

  function setupAPIKeysDiscovery(apiKeys: Array<{ keyId: string; displayName?: string }>) {
    // Secret Manager: 空
    mocks.listSecretsAsyncMock.mockReturnValue((async function* () {
      // no secrets
    })())
    // SA なし
    mocks.saListMock.mockResolvedValueOnce({
      data: { accounts: [], nextPageToken: null },
    })
    // API Keys
    mocks.apiKeysListMock.mockResolvedValueOnce({
      data: {
        keys: apiKeys.map((k) => ({
          name: `projects/test-project/locations/global/keys/${k.keyId}`,
          uid: k.keyId,
          displayName: k.displayName ?? null,
          createTime: '2024-01-01T00:00:00Z',
        })),
        nextPageToken: null,
      },
    })
  }


  it('Google Cloud integration が未設定の場合エラーをスローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.readGCPCredentialMock.mockResolvedValue(null)

    await expect(scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())).rejects.toThrow('not configured')
  })

  it('インテグレーションが存在しない場合エラーをスローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(undefined)

    await expect(scanGCPIntegration('unknown-id', 'org-1', createScanLogCollector())).rejects.toThrow('not found')
  })

  it('Google Cloud 以外のインテグレーションタイプはエラーをスローする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({
      ...mockIntegration,
      type: 'github',
    })

    await expect(scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())).rejects.toThrow(
      'not a Google Cloud integration',
    )
  })

  it('private_key が壊れている場合はスキャンを失敗させる（0 件成功にしない）', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.readGCPCredentialMock.mockResolvedValueOnce({
      type: 'gcp',
      serviceAccountKeyJson: JSON.stringify({
        type: 'service_account',
        project_id: 'test-project',
        private_key_id: 'key-id',
        // literal な \n が実改行に戻らないまま保存された等で壊れた鍵
        private_key: 'broken',
        client_email: 'sa@test-project.iam.gserviceaccount.com',
      }),
      organizationId: null,
      projectId: 'test-project',
    })

    await expect(scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())).rejects.toThrow(
      'サービスアカウントキーを読み込めません',
    )
  })

  it('キーレス連携（impersonation）でもスキャンが完走する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    // Impersonated のコンストラクタが source の universeDomain を参照する
    mocks.resolveGCPSourceAuthClientMock.mockResolvedValue({ universeDomain: 'googleapis.com' })
    mocks.readGCPCredentialMock.mockResolvedValue({
      type: 'gcp',
      authMethod: 'impersonation',
      serviceAccountEmail: 'tenant-abc@seiton-agents.iam.gserviceaccount.com',
      organizationId: null,
      projectId: 'test-project',
    })
    setupSecretsDiscovery([{ name: 'NEW_SECRET' }])
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result).toMatchObject({ found: 1, created: 1, updated: 0, deleted: 0, credentialsCreated: 0 })
    expect(mocks.resolveGCPSourceAuthClientMock).toHaveBeenCalledTimes(1)
    // impersonate 先がこの組織に払い出した SA であることを検証してからクライアントを作る
    expect(mocks.isTenantServiceAccountOwnedByMock).toHaveBeenCalledWith(
      'org-1',
      'tenant-abc@seiton-agents.iam.gserviceaccount.com',
    )
  })

  it('他組織のテナント SA を指す credential ではスキャンを中止する（confused deputy 対策）', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.readGCPCredentialMock.mockResolvedValue({
      type: 'gcp',
      authMethod: 'impersonation',
      serviceAccountEmail: 'tenant-other@seiton-agents.iam.gserviceaccount.com',
      organizationId: null,
      projectId: 'test-project',
    })
    mocks.isTenantServiceAccountOwnedByMock.mockResolvedValue(false)

    await expect(
      scanGCPIntegration('integration-1', 'org-1', createScanLogCollector()),
    ).rejects.toThrow('この組織で有効なテナントサービスアカウントではない')
    // 認証クライアントを作る前に落とす（他組織の SA でトークンを取りにいかない）
    expect(mocks.resolveGCPSourceAuthClientMock).not.toHaveBeenCalled()
  })

  it('キー方式では SA の所有検証を行わない（既存接続に影響しない）', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSecretsDiscovery([{ name: 'NEW_SECRET' }])
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)

    await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(mocks.isTenantServiceAccountOwnedByMock).not.toHaveBeenCalled()
  })

  it('新規シークレットを identity_location として INSERT する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSecretsDiscovery([{ name: 'NEW_SECRET' }])
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result).toMatchObject({ found: 1, created: 1, updated: 0, deleted: 0, credentialsCreated: 0 })
    // リソース種別ごとの内訳（scan_logs.summary）を返す
    expect(result.summary).toEqual([
      { resource: 'gcp_secrets', found: 1, created: 1, updated: 0, deleted: 0 },
      { resource: 'gcp_service_account_keys', found: 0, credentialsCreated: 0 },
      { resource: 'gcp_api_keys', found: 0, credentialsCreated: 0 },
    ])
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(1)
    expect(mocks.txValuesMock).toHaveBeenCalledWith(
      expect.objectContaining({
        path: 'test-project/NEW_SECRET',
        configUrl:
          'https://console.cloud.google.com/security/secret-manager/secret/NEW_SECRET/versions?project=test-project',
      }),
    )
  })

  it('既存シークレットを UPDATE（lastSeenAt・rawMetadata 更新）する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSecretsDiscovery([{ name: 'EXISTING' }])
    mocks.txFindFirstMock.mockResolvedValueOnce({ id: 'loc-1' })

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result).toMatchObject({ found: 1, created: 0, updated: 1, deleted: 0, credentialsCreated: 0 })
    expect(mocks.txInsertMock).not.toHaveBeenCalled()
    const setCall = mocks.txSetMock.mock.calls[0]?.[0]
    expect(setCall).toMatchObject({ archivedAt: null })
  })

  it('既存シークレットの UPDATE でも configUrl を書き込む（未設定レコードのバックフィル）', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSecretsDiscovery([{ name: 'EXISTING' }])
    mocks.txFindFirstMock.mockResolvedValueOnce({ id: 'loc-1', configUrl: null })

    await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    const setCall = mocks.txSetMock.mock.calls[0]?.[0]
    expect(setCall).toMatchObject({
      configUrl:
        'https://console.cloud.google.com/security/secret-manager/secret/EXISTING/versions?project=test-project',
    })
  })

  it('スキャンで検出されなくなったシークレットを soft-delete する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSecretsDiscovery([{ name: 'CURRENT' }])
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)
    mocks.txReturningMock.mockResolvedValueOnce([{ id: 'loc-old' }])

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.deleted).toBe(1)
    expect(mocks.txSetMock).toHaveBeenCalledWith(
      expect.objectContaining({ archivedAt: expect.any(Date), archivedReason: null }),
    )
  })

  it('シークレットが 0 件の場合、既存のすべての location を soft-delete する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupEmptyDiscovery()
    mocks.txReturningMock.mockResolvedValueOnce([{ id: 'loc-1' }, { id: 'loc-2' }])

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result).toMatchObject({ found: 0, created: 0, updated: 0, deleted: 2, credentialsCreated: 0 })
  })

  it('SA キー検出時に Credential のみ作成される（Location は作成しない）', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSAKeysDiscovery('sa@test.iam.gserviceaccount.com', [{ keyId: 'abcdef123456' }])

    // Credential findFirst → 存在しない
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.credentialsCreated).toBe(1)
    // Credential の INSERT のみ（Location や nhi_links は作成しない）
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(1)
    // configUrl が SA 詳細ページを指すこと
    const insertValues = mocks.txValuesMock.mock.calls[0]?.[0]
    expect(insertValues).toMatchObject({
      // 名前は作成時に SA のメールアドレスから自動生成する
      name: 'sa@test.iam.gserviceaccount.com',
      configUrl: 'https://console.cloud.google.com/iam-admin/serviceaccounts/details/101308040572104320377?project=test-project',
    })
  })

  it('同じ SA キーの2回目のスキャンでは credential が重複作成されない', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSAKeysDiscovery('sa@test.iam.gserviceaccount.com', [{ keyId: 'abcdef123456' }])

    // Credential findFirst → 既存
    mocks.txCredentialFindFirstMock.mockResolvedValue({ id: 'cred-existing' })

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.credentialsCreated).toBe(0)
    expect(mocks.txInsertMock).not.toHaveBeenCalled()
  })

  it.each([
    // 有効なキーでは disabled が省略される
    [undefined, 'active'],
    [true, 'inactive'],
  ])('SA キーの disabled: %s を issuer_status に %s として保存する', async (disabled, expected) => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSAKeysDiscovery('sa@test.iam.gserviceaccount.com', [{ keyId: 'abcdef123456', disabled }])
    mocks.txCredentialFindFirstMock.mockResolvedValue({ id: 'cred-existing' })

    await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(mocks.txSetMock).toHaveBeenCalledWith(
      expect.objectContaining({ issuerStatus: expected, issuerMissingSince: null }),
    )
  })

  it('複数の SA キーでそれぞれ Credential が作成される', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSAKeysDiscovery('sa@test.iam.gserviceaccount.com', [
      { keyId: 'key-id-aaaaaa' },
      { keyId: 'key-id-bbbbbb' },
    ])

    // Credential findFirst → 存在しない
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.credentialsCreated).toBe(2)
    // Credential 2件の INSERT のみ
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(2)
  })

  it('labels から setterEmail を抽出する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSecretsDiscovery([{ name: 'SECRET_WITH_OWNER', labels: { owner: 'user@example.com' } }])
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)

    await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    // INSERT の values 呼び出しを確認
    const insertValues = mocks.txValuesMock.mock.calls[0]?.[0]
    expect(insertValues).toMatchObject({
      setterEmail: 'user@example.com',
    })
  })

  it('アノテーションとラベルをオーナーの照合に渡し、アノテーションは保存しない', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce({ ...mockIntegration, config: { teamLabelKey: 'team' } })
    setupSecretsDiscovery([{ name: 'S', labels: { team: 'platform' }, annotations: { team: 'Platform Team' } }])
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)

    await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    const params = mocks.applyOwnerLabels.mock.lastCall?.[2]
    expect(params.keys).toEqual({ team: 'team', admin: null })
    expect([...params.labelsByIdentifier.values()]).toEqual([
      [
        { key: 'team', value: 'Platform Team', confidential: true },
        { key: 'team', value: 'platform' },
      ],
    ])
    expect(JSON.stringify(mocks.txValuesMock.mock.calls)).not.toContain('Platform Team')
  })

  it('labels の created_by を優先的に setterEmail として抽出する', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupSecretsDiscovery([{
      name: 'SECRET_MULTI_LABELS',
      labels: { created_by: 'creator@example.com', owner: 'owner@example.com' },
    }])
    mocks.txFindFirstMock.mockResolvedValueOnce(undefined)

    await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    const insertValues = mocks.txValuesMock.mock.calls[0]?.[0]
    expect(insertValues).toMatchObject({
      setterEmail: 'creator@example.com',
    })
  })

  it('Organization ID 設定時に複数プロジェクトをスキャンする', async () => {
    mocks.readGCPCredentialMock.mockResolvedValue({
      type: 'gcp',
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

    // 両プロジェクトの API Keys: 空
    mocks.apiKeysListMock
      .mockResolvedValueOnce({ data: { keys: [], nextPageToken: null } })
      .mockResolvedValueOnce({ data: { keys: [], nextPageToken: null } })

    // Location findFirst → 存在しない
    mocks.txFindFirstMock.mockResolvedValue(undefined)

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.found).toBe(2)
    expect(result.created).toBe(2)
  })

  /** listSecrets が指定したエラーで失敗する */
  function failSecretsDiscovery(message: string, details: object = {}) {
    mocks.listSecretsAsyncMock.mockReturnValue({
      [Symbol.asyncIterator]() {
        return { next: () => Promise.reject(Object.assign(new Error(message), details)) }
      },
    })
  }

  it('どの種別も取得できなかった場合はスキャンを失敗させる（キー失効等での全削除防止）', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    failSecretsDiscovery('16 UNAUTHENTICATED: invalid credentials')
    mocks.saListMock.mockRejectedValueOnce(new Error('invalid_grant'))
    mocks.apiKeysListMock.mockRejectedValueOnce(new Error('invalid_grant'))

    await expect(scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())).rejects.toThrow(
      'いずれも取得できませんでした',
    )

    expect(mocks.transactionMock).not.toHaveBeenCalled()
  })

  it('単一プロジェクトで Secret Manager だけを取得できない場合は、警告を残して他の種別を取り込む', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupAPIKeysDiscovery([{ keyId: 'api-key-1', displayName: 'My Key' }])
    failSecretsDiscovery('7 PERMISSION_DENIED: Secret Manager API has not been used')
    mocks.txCredentialFindFirstMock.mockResolvedValueOnce(undefined)
    const collector = createScanLogCollector()

    const result = await scanGCPIntegration('integration-1', 'org-1', collector)

    expect(result.credentialsCreated).toBe(1)
    expect(result.deleted).toBe(0)
    expect(collector.drain().filter((entry) => entry.level === 'warn').map((entry) => entry.message)).toEqual([
      expect.stringContaining('プロジェクト test-project の Secret Manager 取得に失敗しました'),
    ])
  })

  it.each([
    ['SA 一覧', () => {
      mocks.saListMock.mockResolvedValueOnce({ data: { accounts: [], nextPageToken: null } })
      mocks.apiKeysListMock.mockRejectedValueOnce(new Error('API Keys API is disabled'))
    }],
    ['API キー', () => {
      mocks.saListMock.mockRejectedValueOnce(new Error('IAM API is disabled'))
      mocks.apiKeysListMock.mockResolvedValueOnce({ data: { keys: [], nextPageToken: null } })
    }],
  ])('%s だけでも取得できれば（0 件でも）スキャンを続行する', async (_, setup) => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    failSecretsDiscovery('7 PERMISSION_DENIED: Secret Manager API has not been used')
    setup()

    await expect(scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())).resolves.toMatchObject({ found: 0 })
  })

  describe('Secret Manager API の無効化', () => {
    const disabled = {
      reason: 'SERVICE_DISABLED',
      errorInfoMetadata: { service: 'secretmanager.googleapis.com', consumer: 'projects/123' },
    }
    const archivedReasons = () =>
      mocks.txSetMock.mock.calls
        .map(([values]) => values as { archivedAt?: Date | null; archivedReason?: string | null })
        .filter((values) => values.archivedAt instanceof Date)
        .map((values) => values.archivedReason)

    it('対象プロジェクト自身の API が無効なら、理由を付けてアーカイブし、警告にはしない', async () => {
      mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
      setupEmptyDiscovery()
      failSecretsDiscovery('7 PERMISSION_DENIED', disabled)
      mocks.getProjectMock.mockResolvedValueOnce([{ name: 'projects/123' }])
      const collector = createScanLogCollector()

      await scanGCPIntegration('integration-1', 'org-1', collector)

      expect(archivedReasons()).toEqual([null, 'api_disabled'])
      expect(collector.hasWarnings()).toBe(false)
    })

    it.each([
      ['別のプロジェクトの API が無効', () => mocks.getProjectMock.mockResolvedValueOnce([{ name: 'projects/999' }])],
      ['プロジェクト番号を取得できない', () => mocks.getProjectMock.mockRejectedValueOnce(new Error('denied'))],
    ])('%s 場合は、理由付きのアーカイブをせず警告を残す', async (_, setup) => {
      mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
      setupEmptyDiscovery()
      failSecretsDiscovery('7 PERMISSION_DENIED', disabled)
      setup()
      const collector = createScanLogCollector()

      await scanGCPIntegration('integration-1', 'org-1', collector)

      expect(archivedReasons()).toEqual([null])
      expect(collector.hasWarnings()).toBe(true)
    })

    it('他の種別をすべて取得できなくても、API が無効だと確認できていれば続行する', async () => {
      mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
      failSecretsDiscovery('7 PERMISSION_DENIED', disabled)
      mocks.saListMock.mockRejectedValueOnce(new Error('IAM API is disabled'))
      mocks.apiKeysListMock.mockRejectedValueOnce(new Error('API Keys API is disabled'))
      mocks.getProjectMock.mockResolvedValueOnce([{ name: 'projects/123' }])

      await expect(scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())).resolves.toMatchObject({ found: 0 })
    })
  })

  it('一部プロジェクトの Secret Manager 取得失敗ではスキャンを継続する（組織スキャン）', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.readGCPCredentialMock.mockResolvedValueOnce({
      type: 'gcp',
      serviceAccountKeyJson: mockGCPConfig.serviceAccountKeyJson,
      organizationId: 'org-999',
      projectId: null,
    })
    // 組織直下に 2 プロジェクト
    mocks.listProjectsAsyncMock.mockReturnValue((async function* () {
      yield { projectId: 'ok-project', displayName: 'OK', state: 'ACTIVE' }
      yield { projectId: 'broken-project', displayName: 'Broken', state: 'ACTIVE' }
    })())
    // ok-project は 1 件、broken-project は API 無効相当で失敗
    mocks.listSecretsAsyncMock.mockImplementation(({ parent }: { parent: string }) => {
      if (parent === 'projects/broken-project') {
        return {
          [Symbol.asyncIterator]() {
            return {
              next() {
                return Promise.reject(new Error('7 PERMISSION_DENIED: Secret Manager API has not been used'))
              },
            }
          },
        }
      }
      return (async function* () {
        yield {
          name: 'projects/ok-project/secrets/OK_SECRET',
          createTime: { seconds: 1704067200 },
          labels: {},
          replication: null,
        }
      })()
    })
    mocks.saListMock.mockResolvedValue({ data: { accounts: [], nextPageToken: null } })
    mocks.apiKeysListMock.mockResolvedValue({ data: { keys: [], nextPageToken: null } })
    mocks.txFindFirstMock.mockResolvedValue(undefined)

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    // ok-project のシークレットは取り込まれ、スキャンは成功する
    expect(result.found).toBe(1)
    expect(result.created).toBe(1)
  })

  it('組織のプロジェクト列挙に失敗した場合はスキャンを失敗させる（既存 location を soft-delete しない）', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    mocks.readGCPCredentialMock.mockResolvedValueOnce({
      type: 'gcp',
      serviceAccountKeyJson: mockGCPConfig.serviceAccountKeyJson,
      organizationId: 'org-999',
      projectId: null,
    })
    mocks.listProjectsAsyncMock.mockReturnValue({
      [Symbol.asyncIterator]() {
        return {
          next() {
            return Promise.reject(new Error('Permission denied'))
          },
        }
      },
    })

    await expect(scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())).rejects.toThrow('Permission denied')

    // soft-delete（tx.update）まで到達していないこと
    expect(mocks.txUpdateMock).not.toHaveBeenCalled()
  })

  it('Organization ID と Project ID 両方設定時に Organization 優先', async () => {
    mocks.readGCPCredentialMock.mockResolvedValue({
      type: 'gcp',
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
    mocks.apiKeysListMock.mockResolvedValueOnce({
      data: { keys: [], nextPageToken: null },
    })

    mocks.txFindFirstMock.mockResolvedValue(undefined)

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    // Organization の1プロジェクトのみスキャン（test-project は無視）
    expect(result.found).toBe(1)
    expect(result.created).toBe(1)
    // listProjectsAsync が呼ばれている = Organization 経由
    expect(mocks.listProjectsAsyncMock).toHaveBeenCalled()
  })

  it('Organization ID のみ設定時に正常動作する', async () => {
    mocks.readGCPCredentialMock.mockResolvedValue({
      type: 'gcp',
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
    mocks.apiKeysListMock.mockResolvedValueOnce({
      data: { keys: [], nextPageToken: null },
    })

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.found).toBe(0)
    expect(mocks.listProjectsAsyncMock).toHaveBeenCalled()
  })

  it('API Key 検出時に Credential が作成される', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupAPIKeysDiscovery([{ keyId: 'api-key-uuid-1', displayName: 'My API Key' }])

    // resolveServiceKeyType: SA Key 用と API Key 用の2回呼ばれる
    mocks.resolveServiceKeyTypeMock
      .mockResolvedValueOnce({ serviceId: 'svc-gcp', keyTypeId: 'kt-sa-key' })
      .mockResolvedValueOnce({ serviceId: 'svc-gcp', keyTypeId: 'kt-api-key' })

    // Credential findFirst → 存在しない
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.credentialsCreated).toBe(1)
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(1)
    // configUrl が API Key の設定ページを指すこと
    const insertValues = mocks.txValuesMock.mock.calls[0]?.[0]
    expect(insertValues).toMatchObject({
      configUrl: 'https://console.cloud.google.com/apis/credentials/key/api-key-uuid-1?project=test-project',
    })
  })

  it('同じ API Key の重複スキャンで Credential が重複作成されない（permissions 同一、configUrl 設定済み）', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupAPIKeysDiscovery([{ keyId: 'api-key-uuid-1', displayName: 'My API Key' }])

    mocks.resolveServiceKeyTypeMock
      .mockResolvedValueOnce({ serviceId: 'svc-gcp', keyTypeId: 'kt-sa-key' })
      .mockResolvedValueOnce({ serviceId: 'svc-gcp', keyTypeId: 'kt-api-key' })

    // Credential findFirst → 既存（permissions の details が同一、configUrl 設定済み）
    mocks.txCredentialFindFirstMock.mockResolvedValue({
      id: 'cred-existing',
      permissions: { source: 'scanner', summary: 'api-key', details: {} },
      configUrl: 'https://console.cloud.google.com/apis/credentials/key/api-key-uuid-1?project=test-project',
    })

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.credentialsCreated).toBe(0)
    expect(mocks.txInsertMock).not.toHaveBeenCalled()
    // permissions が同一かつ configUrl も設定済みなので credentials の内容更新は呼ばれない
    // （soft-delete と存在同期の update は内容更新ではないため除外して数える）
    const contentUpdates = mocks.txSetMock.mock.calls
      .map((call) => call[0] as Record<string, unknown>)
      .filter((values) => 'permissions' in values || 'configUrl' in values)
    expect(contentUpdates).toHaveLength(0)
  })

  it('既存 API Key Credential に configUrl が未設定の場合バックフィルする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupAPIKeysDiscovery([{ keyId: 'api-key-uuid-1', displayName: 'My API Key' }])

    mocks.resolveServiceKeyTypeMock
      .mockResolvedValueOnce({ serviceId: 'svc-gcp', keyTypeId: 'kt-sa-key' })
      .mockResolvedValueOnce({ serviceId: 'svc-gcp', keyTypeId: 'kt-api-key' })

    // Credential findFirst → 既存（permissions の details が同一だが configUrl 未設定）
    mocks.txCredentialFindFirstMock.mockResolvedValue({
      id: 'cred-existing',
      permissions: { source: 'scanner', summary: 'api-key', details: {} },
      configUrl: null,
    })

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.credentialsCreated).toBe(0)
    // configUrl のバックフィル update が 1 回（soft-delete・存在同期の update とは別）
    const setCall = mocks.txSetMock.mock.calls
      .map((call) => call[0] as Record<string, unknown>)
      .find((values) => 'configUrl' in values)
    expect(setCall).toMatchObject({
      configUrl: 'https://console.cloud.google.com/apis/credentials/key/api-key-uuid-1?project=test-project',
    })
  })

  it('API Key の restrictions が変更された場合 permissions を上書きする', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)

    // rawMetadata に restrictions を含む API Key
    mocks.listSecretsAsyncMock.mockReturnValue((async function* () {})())
    mocks.saListMock.mockResolvedValueOnce({
      data: { accounts: [], nextPageToken: null },
    })
    mocks.apiKeysListMock.mockResolvedValueOnce({
      data: {
        keys: [{
          name: 'projects/test-project/locations/global/keys/api-key-uuid-1',
          uid: 'api-key-uuid-1',
          displayName: 'My API Key',
          createTime: '2024-01-01T00:00:00Z',
          restrictions: { browserKeyRestrictions: { allowedReferrers: ['https://example.com'] } },
        }],
        nextPageToken: null,
      },
    })

    mocks.resolveServiceKeyTypeMock
      .mockResolvedValueOnce({ serviceId: 'svc-gcp', keyTypeId: 'kt-sa-key' })
      .mockResolvedValueOnce({ serviceId: 'svc-gcp', keyTypeId: 'kt-api-key' })

    // Credential findFirst → 既存（古い restrictions）
    mocks.txCredentialFindFirstMock.mockResolvedValue({
      id: 'cred-existing',
      permissions: { source: 'scanner', summary: 'api-key', details: { browserKeyRestrictions: { allowedReferrers: ['https://old.com'] } } },
    })

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.credentialsCreated).toBe(0)
    // permissions の update が 1 回（soft-delete・存在同期の update とは別）
    const setCall = mocks.txSetMock.mock.calls
      .map((call) => call[0] as Record<string, unknown>)
      .find((values) => 'permissions' in values)
    expect(setCall).toMatchObject({
      permissions: {
        source: 'scanner',
        summary: 'api-key',
        details: { browserKeyRestrictions: { allowedReferrers: ['https://example.com'] } },
      },
    })
  })

  it('複数 API Key の Credential 作成', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupAPIKeysDiscovery([
      { keyId: 'api-key-uuid-1', displayName: 'Key 1' },
      { keyId: 'api-key-uuid-2', displayName: 'Key 2' },
    ])

    mocks.resolveServiceKeyTypeMock
      .mockResolvedValueOnce({ serviceId: 'svc-gcp', keyTypeId: 'kt-sa-key' })
      .mockResolvedValueOnce({ serviceId: 'svc-gcp', keyTypeId: 'kt-api-key' })

    // Credential findFirst → 存在しない
    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    expect(result.credentialsCreated).toBe(2)
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(2)
  })

  it('Firebase 自動作成 API Key は Credential 作成対象から除外される', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValueOnce(mockIntegration)
    setupAPIKeysDiscovery([
      { keyId: 'firebase-browser', displayName: 'Browser key (auto created by Firebase)' },
      { keyId: 'firebase-android', displayName: 'Android key (auto created by Firebase)' },
      { keyId: 'custom-key', displayName: 'My Custom Key' },
    ])

    mocks.resolveServiceKeyTypeMock
      .mockResolvedValueOnce({ serviceId: 'svc-gcp', keyTypeId: 'kt-sa-key' })
      .mockResolvedValueOnce({ serviceId: 'svc-gcp', keyTypeId: 'kt-api-key' })

    mocks.txCredentialFindFirstMock.mockResolvedValue(undefined)

    const result = await scanGCPIntegration('integration-1', 'org-1', createScanLogCollector())

    // Firebase 2件は除外、カスタム1件のみ作成
    expect(result.credentialsCreated).toBe(1)
    expect(mocks.txInsertMock).toHaveBeenCalledTimes(1)
  })
})
