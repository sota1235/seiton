import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('./scanner-error', () => ({
  logScannerError: vi.fn(),
}))

import { fetchSecretManagerSecrets, fetchServiceAccounts, fetchServiceAccountKeys, fetchOrganizationProjects, fetchAPIKeys } from './gcp-fetch'
import type { SecretManagerServiceClient } from '@google-cloud/secret-manager'
import type { FoldersClient, ProjectsClient } from '@google-cloud/resource-manager'
import type { iam_v1 } from '@googleapis/iam'
import type { apikeys_v2 } from '@googleapis/apikeys'

describe('fetchSecretManagerSecrets', () => {
  beforeEach(() => vi.clearAllMocks())

  function makeMockClient(secrets: Array<Record<string, unknown>>): SecretManagerServiceClient {
    return {
      listSecretsAsync: vi.fn().mockReturnValue((async function* () {
        for (const secret of secrets) {
          yield secret
        }
      })()),
    } as unknown as SecretManagerServiceClient
  }

  it('Secret Manager のシークレットを DiscoveredGCPSecret 形式に変換して返す', async () => {
    const client = makeMockClient([
      {
        name: 'projects/my-project/secrets/MY_SECRET',
        createTime: { seconds: 1704067200 },
        labels: { env: 'production' },
        replication: { automatic: {} },
      },
    ])

    const result = await fetchSecretManagerSecrets(client, 'my-project')

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      name: 'MY_SECRET',
      projectId: 'my-project',
      locationType: 'gcp_secret_manager',
      rawMetadata: expect.objectContaining({
        name: 'projects/my-project/secrets/MY_SECRET',
        labels: { env: 'production' },
      }),
    })
  })

  it('複数のシークレットを全件取得する', async () => {
    const secrets = Array.from({ length: 150 }, (_, i) => ({
      name: `projects/my-project/secrets/SECRET_${i}`,
      createTime: { seconds: 1704067200 },
      labels: {},
      replication: null,
    }))

    const client = makeMockClient(secrets)
    const result = await fetchSecretManagerSecrets(client, 'my-project')

    expect(result).toHaveLength(150)
    expect(result[0]?.name).toBe('SECRET_0')
    expect(result[149]?.name).toBe('SECRET_149')
  })

  it('API エラー時は throw する（0 件成功として扱わない）', async () => {
    const client = {
      listSecretsAsync: vi.fn().mockImplementation(() => {
        // AsyncIterable を返すが、iteration 開始時にエラーを投げる
        return {
          [Symbol.asyncIterator]() {
            return {
              next() {
                return Promise.reject(new Error('Permission denied'))
              },
            }
          },
        }
      }),
    } as unknown as SecretManagerServiceClient

    await expect(fetchSecretManagerSecrets(client, 'my-project')).rejects.toThrow('Permission denied')
  })
})

describe('fetchServiceAccounts', () => {
  beforeEach(() => vi.clearAllMocks())

  function makeMockIamClient(pages: Array<{ accounts: Array<{ email: string; displayName?: string }>; nextPageToken?: string }>): iam_v1.Iam {
    const listMock = vi.fn()
    for (const page of pages) {
      listMock.mockResolvedValueOnce({
        data: {
          accounts: page.accounts,
          nextPageToken: page.nextPageToken ?? null,
        },
      })
    }
    return {
      projects: {
        serviceAccounts: {
          list: listMock,
        },
      },
    } as unknown as iam_v1.Iam
  }

  it('サービスアカウント一覧を取得する', async () => {
    const client = makeMockIamClient([
      {
        accounts: [
          { email: 'sa1@project.iam.gserviceaccount.com', displayName: 'SA 1' },
          { email: 'sa2@project.iam.gserviceaccount.com' },
        ],
      },
    ])

    const result = await fetchServiceAccounts(client, 'my-project')

    expect(result).toHaveLength(2)
    expect(result[0]).toMatchObject({
      email: 'sa1@project.iam.gserviceaccount.com',
      displayName: 'SA 1',
    })
    expect(result[1]).toMatchObject({
      email: 'sa2@project.iam.gserviceaccount.com',
      displayName: null,
    })
  })

  it('ページネーションで全件取得する', async () => {
    const client = makeMockIamClient([
      {
        accounts: Array.from({ length: 100 }, (_, i) => ({
          email: `sa-${i}@project.iam.gserviceaccount.com`,
        })),
        nextPageToken: 'token-page2',
      },
      {
        accounts: [{ email: 'sa-100@project.iam.gserviceaccount.com' }],
      },
    ])

    const result = await fetchServiceAccounts(client, 'my-project')

    expect(result).toHaveLength(101)
    expect(result[0]?.email).toBe('sa-0@project.iam.gserviceaccount.com')
    expect(result[100]?.email).toBe('sa-100@project.iam.gserviceaccount.com')
  })

  it('API エラー時は空配列を返す', async () => {
    const client = {
      projects: {
        serviceAccounts: {
          list: vi.fn().mockRejectedValueOnce(new Error('403 Forbidden')),
        },
      },
    } as unknown as iam_v1.Iam

    const result = await fetchServiceAccounts(client, 'my-project')
    expect(result).toEqual([])
  })
})

describe('fetchServiceAccountKeys', () => {
  beforeEach(() => vi.clearAllMocks())

  function makeMockIamClient(keys: Array<Record<string, unknown>>): iam_v1.Iam {
    return {
      projects: {
        serviceAccounts: {
          keys: {
            list: vi.fn().mockResolvedValueOnce({
              data: { keys },
            }),
          },
        },
      },
    } as unknown as iam_v1.Iam
  }

  it('USER_MANAGED キーを DiscoveredServiceAccountKey 形式に変換して返す', async () => {
    const client = makeMockIamClient([
      {
        name: 'projects/my-project/serviceAccounts/sa@proj.iam.gserviceaccount.com/keys/key-id-123',
        keyAlgorithm: 'KEY_ALG_RSA_2048',
        keyOrigin: 'GOOGLE_PROVIDED',
        keyType: 'USER_MANAGED',
        validAfterTime: '2024-01-01T00:00:00Z',
        validBeforeTime: '2025-01-01T00:00:00Z',
        disabled: false,
      },
    ])

    const result = await fetchServiceAccountKeys(client, 'my-project', 'sa@proj.iam.gserviceaccount.com', '101308040572104320377')

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      keyId: 'key-id-123',
      serviceAccountEmail: 'sa@proj.iam.gserviceaccount.com',
      projectId: 'my-project',
      rawMetadata: expect.objectContaining({
        keyAlgorithm: 'KEY_ALG_RSA_2048',
        keyType: 'USER_MANAGED',
        disabled: false,
      }),
    })
  })

  it('複数のキーを取得する', async () => {
    const client = makeMockIamClient([
      {
        name: 'projects/p/serviceAccounts/sa@p.iam.gserviceaccount.com/keys/key-1',
        keyType: 'USER_MANAGED',
      },
      {
        name: 'projects/p/serviceAccounts/sa@p.iam.gserviceaccount.com/keys/key-2',
        keyType: 'USER_MANAGED',
      },
    ])

    const result = await fetchServiceAccountKeys(client, 'p', 'sa@p.iam.gserviceaccount.com', null)

    expect(result).toHaveLength(2)
    expect(result[0]?.keyId).toBe('key-1')
    expect(result[1]?.keyId).toBe('key-2')
  })

  it('キーが存在しない場合は空配列を返す', async () => {
    const client = makeMockIamClient([])
    const result = await fetchServiceAccountKeys(client, 'p', 'sa@p.iam.gserviceaccount.com', null)
    expect(result).toEqual([])
  })

  it('API エラー時は空配列を返す', async () => {
    const client = {
      projects: {
        serviceAccounts: {
          keys: {
            list: vi.fn().mockRejectedValueOnce(new Error('Permission denied')),
          },
        },
      },
    } as unknown as iam_v1.Iam

    const result = await fetchServiceAccountKeys(client, 'p', 'sa@p.iam.gserviceaccount.com', null)
    expect(result).toEqual([])
  })
})

describe('fetchOrganizationProjects', () => {
  beforeEach(() => vi.clearAllMocks())

  type MockProject = { projectId?: string | null; displayName?: string | null; state?: string }
  type MockFolder = { name?: string | null; state?: string }

  // parent ごとの直下プロジェクトを返すモック。マップにない parent は空を返す
  function makeMockProjectsClientByParent(byParent: Record<string, MockProject[]>): ProjectsClient {
    return {
      listProjectsAsync: vi.fn().mockImplementation(({ parent }: { parent: string }) =>
        (async function* () {
          for (const project of byParent[parent] ?? []) {
            yield project
          }
        })(),
      ),
    } as unknown as ProjectsClient
  }

  function makeMockProjectsClient(projects: MockProject[]): ProjectsClient {
    return makeMockProjectsClientByParent({ 'organizations/org-123': projects })
  }

  // parent ごとの直下フォルダを返すモック
  function makeMockFoldersClient(byParent: Record<string, MockFolder[]> = {}): FoldersClient {
    return {
      listFoldersAsync: vi.fn().mockImplementation(({ parent }: { parent: string }) =>
        (async function* () {
          for (const folder of byParent[parent] ?? []) {
            yield folder
          }
        })(),
      ),
    } as unknown as FoldersClient
  }

  it('ACTIVE なプロジェクトのみを返す', async () => {
    const client = makeMockProjectsClient([
      { projectId: 'project-1', displayName: 'Project 1', state: 'ACTIVE' },
      { projectId: 'project-2', displayName: 'Project 2', state: 'DELETE_REQUESTED' },
      { projectId: 'project-3', displayName: null, state: 'ACTIVE' },
    ])

    const result = await fetchOrganizationProjects(client, makeMockFoldersClient(), 'org-123')

    expect(result).toHaveLength(2)
    expect(result[0]).toEqual({ projectId: 'project-1', displayName: 'Project 1' })
    expect(result[1]).toEqual({ projectId: 'project-3', displayName: null })
  })

  it('複数ページのプロジェクトを全件取得する', async () => {
    const projects = Array.from({ length: 50 }, (_, i) => ({
      projectId: `project-${i}`,
      displayName: `Project ${i}`,
      state: 'ACTIVE',
    }))

    const client = makeMockProjectsClient(projects)
    const result = await fetchOrganizationProjects(client, makeMockFoldersClient(), 'org-123')

    expect(result).toHaveLength(50)
    expect(result[0]?.projectId).toBe('project-0')
    expect(result[49]?.projectId).toBe('project-49')
  })

  it('projectId が null のプロジェクトを除外する', async () => {
    const client = makeMockProjectsClient([
      { projectId: 'valid-project', displayName: 'Valid', state: 'ACTIVE' },
      { projectId: null, displayName: 'No ID', state: 'ACTIVE' },
    ])

    const result = await fetchOrganizationProjects(client, makeMockFoldersClient(), 'org-123')

    expect(result).toHaveLength(1)
    expect(result[0]?.projectId).toBe('valid-project')
  })

  it('プロジェクト一覧の取得エラー時は throw する（0 件成功として扱わない）', async () => {
    const client = {
      listProjectsAsync: vi.fn().mockReturnValue({
        [Symbol.asyncIterator]() {
          return {
            next() {
              return Promise.reject(new Error('Permission denied'))
            },
          }
        },
      }),
    } as unknown as ProjectsClient

    await expect(
      fetchOrganizationProjects(client, makeMockFoldersClient(), 'org-123'),
    ).rejects.toThrow('Permission denied')
  })

  it('listProjectsAsync に正しい parent を渡す', async () => {
    const listProjectsAsyncMock = vi.fn().mockReturnValue((async function* () {
      // no projects
    })())

    const client = { listProjectsAsync: listProjectsAsyncMock } as unknown as ProjectsClient

    await fetchOrganizationProjects(client, makeMockFoldersClient(), 'org-456')

    expect(listProjectsAsyncMock).toHaveBeenCalledWith({
      parent: 'organizations/org-456',
    })
  })

  it('フォルダ配下のプロジェクトを再帰的に収集する', async () => {
    const projectsClient = makeMockProjectsClientByParent({
      'organizations/org-123': [{ projectId: 'root-project', displayName: 'Root', state: 'ACTIVE' }],
      'folders/100': [{ projectId: 'folder-project', displayName: 'In Folder', state: 'ACTIVE' }],
      'folders/200': [{ projectId: 'nested-project', displayName: 'Nested', state: 'ACTIVE' }],
    })
    const foldersClient = makeMockFoldersClient({
      'organizations/org-123': [{ name: 'folders/100', state: 'ACTIVE' }],
      'folders/100': [{ name: 'folders/200', state: 'ACTIVE' }],
    })

    const result = await fetchOrganizationProjects(projectsClient, foldersClient, 'org-123')

    expect(result.map((p) => p.projectId)).toEqual(['root-project', 'folder-project', 'nested-project'])
  })

  it('ACTIVE でないフォルダの配下は辿らない', async () => {
    const projectsClient = makeMockProjectsClientByParent({
      'organizations/org-123': [{ projectId: 'root-project', displayName: null, state: 'ACTIVE' }],
      'folders/100': [{ projectId: 'should-not-appear', displayName: null, state: 'ACTIVE' }],
    })
    const foldersClient = makeMockFoldersClient({
      'organizations/org-123': [{ name: 'folders/100', state: 'DELETE_REQUESTED' }],
    })

    const result = await fetchOrganizationProjects(projectsClient, foldersClient, 'org-123')

    expect(result.map((p) => p.projectId)).toEqual(['root-project'])
  })

  it('フォルダ一覧の取得エラー時は throw する（収集済みプロジェクトを 0 件成功として扱わない）', async () => {
    const projectsClient = makeMockProjectsClientByParent({
      'organizations/org-123': [{ projectId: 'root-project', displayName: null, state: 'ACTIVE' }],
    })
    const foldersClient = {
      listFoldersAsync: vi.fn().mockReturnValue({
        [Symbol.asyncIterator]() {
          return {
            next() {
              return Promise.reject(new Error('folders permission denied'))
            },
          }
        },
      }),
    } as unknown as FoldersClient

    await expect(fetchOrganizationProjects(projectsClient, foldersClient, 'org-123')).rejects.toThrow(
      'folders permission denied',
    )
  })
})

describe('fetchAPIKeys', () => {
  beforeEach(() => vi.clearAllMocks())

  function makeMockApiKeysClient(
    pages: Array<{ keys: Array<Record<string, unknown>>; nextPageToken?: string }>,
  ): apikeys_v2.Apikeys {
    const listMock = vi.fn()
    for (const page of pages) {
      listMock.mockResolvedValueOnce({
        data: {
          keys: page.keys,
          nextPageToken: page.nextPageToken ?? null,
        },
      })
    }
    return {
      projects: {
        locations: {
          keys: {
            list: listMock,
          },
        },
      },
    } as unknown as apikeys_v2.Apikeys
  }

  it('API Key を DiscoveredAPIKey 形式に変換して返す', async () => {
    const client = makeMockApiKeysClient([
      {
        keys: [
          {
            name: 'projects/my-project/locations/global/keys/key-uuid-1',
            uid: 'key-uuid-1',
            displayName: 'My API Key',
            createTime: '2024-01-01T00:00:00Z',
            updateTime: '2024-06-01T00:00:00Z',
            annotations: { env: 'production' },
            restrictions: { browserKeyRestrictions: { allowedReferrers: ['*.example.com'] } },
          },
        ],
      },
    ])

    const result = await fetchAPIKeys(client, 'my-project')

    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      keyId: 'key-uuid-1',
      displayName: 'My API Key',
      projectId: 'my-project',
      rawMetadata: expect.objectContaining({
        name: 'projects/my-project/locations/global/keys/key-uuid-1',
        uid: 'key-uuid-1',
        displayName: 'My API Key',
      }),
    })
  })

  it('ページネーションで全件取得する', async () => {
    const client = makeMockApiKeysClient([
      {
        keys: Array.from({ length: 100 }, (_, i) => ({
          name: `projects/my-project/locations/global/keys/key-${i}`,
          uid: `key-${i}`,
          displayName: `Key ${i}`,
        })),
        nextPageToken: 'token-page2',
      },
      {
        keys: [
          {
            name: 'projects/my-project/locations/global/keys/key-100',
            uid: 'key-100',
            displayName: 'Key 100',
          },
        ],
      },
    ])

    const result = await fetchAPIKeys(client, 'my-project')

    expect(result).toHaveLength(101)
    expect(result[0]?.keyId).toBe('key-0')
    expect(result[100]?.keyId).toBe('key-100')
  })

  it('displayName が未設定の場合は null を返す', async () => {
    const client = makeMockApiKeysClient([
      {
        keys: [
          {
            name: 'projects/my-project/locations/global/keys/key-no-name',
            uid: 'key-no-name',
          },
        ],
      },
    ])

    const result = await fetchAPIKeys(client, 'my-project')

    expect(result).toHaveLength(1)
    expect(result[0]?.displayName).toBeNull()
  })

  it('API エラー時は空配列を返す', async () => {
    const client = {
      projects: {
        locations: {
          keys: {
            list: vi.fn().mockRejectedValueOnce(new Error('403 Forbidden')),
          },
        },
      },
    } as unknown as apikeys_v2.Apikeys

    const result = await fetchAPIKeys(client, 'my-project')
    expect(result).toEqual([])
  })

  it('キーが存在しない場合は空配列を返す', async () => {
    const client = makeMockApiKeysClient([{ keys: [] }])
    const result = await fetchAPIKeys(client, 'my-project')
    expect(result).toEqual([])
  })
})
