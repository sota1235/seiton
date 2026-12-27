import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findMany: vi.fn(),
  insert: vi.fn(),
  userFindFirst: vi.fn(),
  autoActivateForIntegration: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      integrations: { findMany: mocks.findMany },
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.userFindFirst },
    },
    insert: mocks.insert,
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  integrations: {},
  autoActivateForIntegration: mocks.autoActivateForIntegration,
  ServiceConfigError: class ServiceConfigError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
    }
  },
}))
vi.mock('@paralleldrive/cuid2', () => ({ createId: () => 'test-id' }))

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

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await GET(makeRequest('http://localhost/api/integrations'), mockCtx)
    expect(res.status).toBe(401)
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
  const returning = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.auth.mockResolvedValue(ADMIN_SESSION)
    returning.mockResolvedValue([{ id: 'test-id', ...validBody }])
    mocks.insert.mockReturnValue({
      values: () => ({ returning }),
    })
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
  })

  it('同名のカスタムサービスがあれば 409 を返し、接続を作らない', async () => {
    const { ServiceConfigError } = await import('@seiton/db')
    mocks.autoActivateForIntegration.mockRejectedValueOnce(new ServiceConfigError('exists', 'DUPLICATE'))
    const res = await POST(
      makeRequest('http://localhost/api/integrations', {
        method: 'POST',
        body: JSON.stringify(validBody),
        headers: { 'Content-Type': 'application/json' },
      }),
      mockCtx,
    )
    expect(res.status).toBe(409)
    expect(mocks.insert).not.toHaveBeenCalled()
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
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it('AWS はロール ARN とリージョンを config に指定して作成できる', async () => {
    const values = vi.fn(() => ({ returning }))
    mocks.insert.mockReturnValue({ values })

    const res = await POST(
      makeRequest('http://localhost/api/integrations', {
        method: 'POST',
        body: JSON.stringify({
          type: 'aws',
          displayName: 'AWS (prod)',
          config: {
            roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
            region: 'ap-northeast-1',
          },
        }),
        headers: { 'Content-Type': 'application/json' },
      }),
      mockCtx,
    )
    expect(res.status).toBe(201)
    expect(values).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'aws',
        config: {
          roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner',
          region: 'ap-northeast-1',
        },
      }),
    )
  })

  it.each([
    ['config が空', {}],
    ['roleArn の形式が不正', { roleArn: 'not-an-arn', region: 'ap-northeast-1' }],
    ['region の形式が不正', { roleArn: 'arn:aws:iam::123456789012:role/seiton-scanner', region: 'Tokyo' }],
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
    expect(mocks.insert).not.toHaveBeenCalled()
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
