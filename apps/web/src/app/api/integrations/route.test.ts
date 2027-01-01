import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findMany: vi.fn(),
  createIntegration: vi.fn(),
  discardCreatedIntegration: vi.fn(),
  userFindFirst: vi.fn(),
  autoActivateForIntegration: vi.fn(),
  findIssueIntegration: vi.fn(),
  verifyIssueIntegration: vi.fn(),
  connectOnePassword: vi.fn(),
  storeCredential: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      integrations: { findMany: mocks.findMany },
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.userFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  integrations: {},
  autoActivateForIntegration: mocks.autoActivateForIntegration,
  createIntegration: mocks.createIntegration,
  discardCreatedIntegration: mocks.discardCreatedIntegration,
  ServiceConfigError: class extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
    }
  },
  findIssueIntegration: mocks.findIssueIntegration,
  isUniqueViolation: (err: { code?: string }) => err.code === '23505',
  IssueLinkError: class extends Error {},
  syncManagedInventory: vi.fn(),
}))
vi.mock('@/lib/issue-integration', () => ({ verifyIssueIntegration: mocks.verifyIssueIntegration }))
vi.mock('@seiton/onepassword', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@seiton/onepassword')>()),
  connectOnePassword: mocks.connectOnePassword,
}))
vi.mock('@seiton/credentials-db', async () => ({
  ...(await vi.importActual<object>('@seiton/credentials-db/public-config')),
  storeCredential: mocks.storeCredential,
}))

import { generateKeyPairSync } from 'node:crypto'
import { GitHubIssuesError } from '@seiton/github-issues'
import { OnePasswordConnectionError } from '@seiton/onepassword'
import { ServiceConfigError } from '@seiton/db'
import { GET, POST } from './route'

const ADMIN_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-2', organizationId: 'org-1', role: 'member' } }

function makeRequest(url: string, init?: RequestInit): NextRequest {
  return new Request(url, init) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({}) }

describe('GET /api/integrations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.findMany.mockResolvedValue([])
  })

  it('admin はインテグレーション一覧を取得できる', async () => {
    const items = [{ id: 'int-1', type: 'github' }]
    mocks.findMany.mockResolvedValue(items)

    const res = await GET(makeRequest('http://localhost/api/integrations'), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ integrations: items })
  })

  it('member もインテグレーション一覧を取得できる', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    mocks.findMany.mockResolvedValue([])

    const res = await GET(makeRequest('http://localhost/api/integrations'), mockCtx)
    expect(res.status).toBe(200)
  })
})

describe('POST /api/integrations', () => {
  const validBody = { type: 'github', displayName: 'GitHub (org)', config: {} }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.createIntegration.mockResolvedValue({ id: 'test-id', ...validBody })
  })

  it('admin はインテグレーションを作成できる', async () => {
    const res = await POST(
      makeRequest('http://localhost/api/integrations', {
        method: 'POST',
        body: JSON.stringify(validBody),
        headers: { 'Content-Type': 'application/json' },
      }),
      mockCtx,
    )
    expect(res.status).toBe(201)
    expect(mocks.createIntegration).toHaveBeenCalledWith({
      organizationId: 'org-1', ...validBody, actor: { actorType: 'user', actorId: 'user-1' },
    })
  })

  it('認証情報を正規化できなければ、理由を返して何も保存しない', async () => {
    // 種別ごとの文言は credential-normalization.test.ts で確かめる
    const res = await POST(
      makeRequest('http://localhost/api/integrations', {
        method: 'POST',
        body: JSON.stringify({
          ...validBody,
          credential: { type: 'github', method: 'private_key', appId: '1', privateKey: 'broken', installationId: 1 },
        }),
      }),
      mockCtx,
    )

    expect(res.status).toBe(400)
    expect((await res.json()).error).toContain('秘密鍵')
    expect(mocks.autoActivateForIntegration).not.toHaveBeenCalled()
    expect(mocks.createIntegration).not.toHaveBeenCalled()
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })

  it('同名のカスタムサービスがある場合は、何も保存せず 409 を返す', async () => {
    mocks.autoActivateForIntegration.mockRejectedValueOnce(new ServiceConfigError('重複', 'DUPLICATE'))

    const res = await POST(
      makeRequest('http://localhost/api/integrations', { method: 'POST', body: JSON.stringify(validBody) }),
      mockCtx,
    )

    expect(res.status).toBe(409)
    expect((await res.json()).error).toContain('カスタムサービスを削除')
    expect(mocks.createIntegration).not.toHaveBeenCalled()
  })

  it('config に許可リスト外のキーを含むリクエストは 400 を返す', async () => {
    const res = await POST(
      makeRequest('http://localhost/api/integrations', {
        method: 'POST',
        body: JSON.stringify({
          ...validBody,
          // config は GET /api/integrations でそのまま返るため、
          // 任意のキー（特に秘密情報）を書き込めてはならない
          config: { privateKey: '-----BEGIN RSA PRIVATE KEY-----' },
        }),
        headers: { 'Content-Type': 'application/json' },
      }),
      mockCtx,
    )
    expect(res.status).toBe(400)
    expect(mocks.createIntegration).not.toHaveBeenCalled()
  })

  it('Anthropic の config は入力から受け取らない（キーレスに見せかけた接続を作らせない）', async () => {
    const res = await POST(
      makeRequest('http://localhost/api/integrations', {
        method: 'POST',
        body: JSON.stringify({
          type: 'anthropic',
          displayName: 'Claude',
          config: { anthropicAuthMethod: 'workload_identity', clientEmail: 'x@p.iam.gserviceaccount.com' },
        }),
        headers: { 'Content-Type': 'application/json' },
      }),
      mockCtx,
    )
    expect(res.status).toBe(201)
    expect(mocks.createIntegration).toHaveBeenCalledWith(expect.objectContaining({ type: 'anthropic', config: {} }))
  })

  it('AWS はロール ARN とリージョンを config に指定して作成できる', async () => {
    const res = await POST(
      makeRequest('http://localhost/api/integrations', {
        method: 'POST',
        body: JSON.stringify({
          type: 'aws',
          displayName: 'AWS (prod)',
          config: {
            roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
            regions: ['ap-northeast-1'],
          },
        }),
        headers: { 'Content-Type': 'application/json' },
      }),
      mockCtx,
    )
    expect(res.status).toBe(201)
    expect(mocks.createIntegration).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'aws',
        config: {
          roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
          regions: ['ap-northeast-1'],
        },
      }),
    )
  })

  it.each([
    ['config が空', {}],
    ['roleArn の形式が不正', { roleArn: 'not-an-arn', regions: ['ap-northeast-1'] }],
    ['regions の形式が不正', { roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner', regions: ['Tokyo'] }],
  ])('AWS の接続設定が不正な場合（%s）は 400 を返す', async (_label, config) => {
    const res = await POST(
      makeRequest('http://localhost/api/integrations', {
        method: 'POST',
        body: JSON.stringify({ type: 'aws', displayName: 'AWS', config }),
        headers: { 'Content-Type': 'application/json' },
      }),
      mockCtx,
    )
    expect(res.status).toBe(400)
    expect(mocks.createIntegration).not.toHaveBeenCalled()
  })

  it('member はインテグレーションを作成できない（403）', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.auth.mockResolvedValue(MEMBER_SESSION)

    const res = await POST(
      makeRequest('http://localhost/api/integrations', {
        method: 'POST',
        body: JSON.stringify(validBody),
        headers: { 'Content-Type': 'application/json' },
      }),
      mockCtx,
    )
    expect(res.status).toBe(403)
  })
})

describe('POST /api/integrations（GitHub Issues）', () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const credential = {
    type: 'github_issues',
    appId: '123',
    installationId: 456,
    privateKey: privateKey.export({ type: 'pkcs1', format: 'pem' }) as string,
  }

  const post = (overrides: Record<string, unknown> = {}) =>
    POST(
      makeRequest('http://localhost/api/integrations', {
        method: 'POST',
        body: JSON.stringify({
          type: 'github_issues',
          displayName: 'GitHub Issues',
          config: { issueRepository: 'my-org/old-name' },
          credential,
          ...overrides,
        }),
        headers: { 'Content-Type': 'application/json' },
      }),
      mockCtx,
    )

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.findIssueIntegration.mockResolvedValue(undefined)
    mocks.verifyIssueIntegration.mockResolvedValue({ ok: true, repository: 'my-org/tasks' })
    mocks.createIntegration.mockResolvedValue({ id: 'test-id', displayName: 'GitHub Issues' })
  })

  it('検証で得た正式なリポジトリ名を保存し、秘密鍵は config に載せない', async () => {
    const res = await post()
    expect(res.status).toBe(201)
    expect(mocks.createIntegration.mock.calls[0]?.[0].config).toEqual({
      issueRepository: 'my-org/tasks',
      appId: '123',
      installationId: 456,
    })
    expect(mocks.storeCredential).toHaveBeenCalledWith(expect.objectContaining({ integrationType: 'github_issues' }))
  })

  it('リポジトリの条件を満たさなければ、理由を返して何も保存しない', async () => {
    mocks.verifyIssueIntegration.mockRejectedValue(new GitHubIssuesError('非公開ではない', 'INVALID_CONNECTION'))
    const res = await post()
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '非公開ではない' })
    expect(mocks.createIntegration).not.toHaveBeenCalled()
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })

  it('接続済みなら 409 を返し、GitHub には問い合わせない', async () => {
    mocks.findIssueIntegration.mockResolvedValue({ id: 'int-1' })
    expect((await post()).status).toBe(409)
    expect(mocks.verifyIssueIntegration).not.toHaveBeenCalled()
  })

  it('同時に接続されて DB の制約に当たったときも 409 を返す', async () => {
    mocks.createIntegration.mockRejectedValue(Object.assign(new Error('duplicate'), { code: '23505' }))
    expect((await post()).status).toBe(409)
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })

  it('鍵を保存できなければ接続を消し、やり直せるようにする', async () => {
    mocks.storeCredential.mockRejectedValueOnce(new Error('db down'))
    await expect(post()).rejects.toThrow('db down')
    expect(mocks.discardCreatedIntegration).toHaveBeenCalledWith({
      integrationId: 'test-id', organizationId: 'org-1', actor: { actorType: 'user', actorId: 'user-1' },
    })
  })
})

describe('POST /api/integrations（1Password）', () => {
  const serviceAccountToken = `ops_${'A'.repeat(40)}`

  const post = () =>
    POST(
      makeRequest('http://localhost/api/integrations', {
        method: 'POST',
        body: JSON.stringify({
          type: 'onepassword',
          displayName: '1Password',
          config: {},
          credential: { type: 'onepassword', serviceAccountToken },
        }),
        headers: { 'Content-Type': 'application/json' },
      }),
      mockCtx,
    )

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    mocks.connectOnePassword.mockResolvedValue({})
    mocks.createIntegration.mockResolvedValue({ id: 'test-id', displayName: '1Password' })
  })

  it('1Password に接続できるトークンを保存する', async () => {
    expect((await post()).status).toBe(201)
    expect(mocks.connectOnePassword).toHaveBeenCalledWith(serviceAccountToken)
    expect(mocks.storeCredential).toHaveBeenCalledWith(expect.objectContaining({ integrationType: 'onepassword' }))
  })

  it.each([
    ['INVALID_TOKEN', 400],
    ['UNAVAILABLE', 502],
  ] as const)('接続できなければ（%s）%d で理由を返し、何も保存しない', async (code, status) => {
    const error = new OnePasswordConnectionError(code)
    mocks.connectOnePassword.mockRejectedValue(error)
    const res = await post()
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error: error.message })
    expect(mocks.autoActivateForIntegration).not.toHaveBeenCalled()
    expect(mocks.createIntegration).not.toHaveBeenCalled()
    expect(mocks.storeCredential).not.toHaveBeenCalled()
  })
})
