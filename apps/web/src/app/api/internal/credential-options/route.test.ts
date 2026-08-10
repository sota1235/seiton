import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const originalEnv = process.env

const mocks = vi.hoisted(() => ({
  getActiveServices: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  getActiveServices: mocks.getActiveServices,
}))

import { GET } from './route'

const mockCtx = { params: Promise.resolve({}) }

function makeRequest(headers: Record<string, string> = {}): NextRequest {
  return new Request('http://localhost/api/internal/credential-options', {
    headers: {
      authorization: 'Bearer test-secret-with-sufficient-entropy-0123456789',
      'x-organization-id': 'org-1',
      ...headers,
    },
  }) as unknown as NextRequest
}

describe('GET /api/internal/credential-options', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv, INTERNAL_API_SECRET: 'test-secret-with-sufficient-entropy-0123456789' }
    mocks.getActiveServices.mockResolvedValue([])
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('認証なしの場合 401 を返す', async () => {
    const res = await GET(
      new Request('http://localhost/api/internal/credential-options') as unknown as NextRequest,
      mockCtx,
    )

    expect(res.status).toBe(401)
    expect(mocks.getActiveServices).not.toHaveBeenCalled()
  })

  it('x-organization-id が無い場合 400 を返す', async () => {
    const res = await GET(
      new Request('http://localhost/api/internal/credential-options', {
        headers: { authorization: 'Bearer test-secret-with-sufficient-entropy-0123456789' },
      }) as unknown as NextRequest,
      mockCtx,
    )

    expect(res.status).toBe(400)
    expect(mocks.getActiveServices).not.toHaveBeenCalled()
  })

  it('有効なサービスとキータイプを返す', async () => {
    mocks.getActiveServices.mockResolvedValue([
      {
        id: 'svc-1',
        name: 'GitHub',
        iconUrl: null,
        isPreset: true,
        isActive: true,
        keyTypes: [{ id: 'kt-1', name: 'Personal Access Token', isPreset: true }],
      },
    ])

    const res = await GET(makeRequest(), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.services).toHaveLength(1)
    expect(body.services[0].keyTypes[0].name).toBe('Personal Access Token')
  })

  it('x-organization-id ヘッダの値をそのまま渡す', async () => {
    await GET(makeRequest({ 'x-organization-id': 'org-42' }), mockCtx)

    expect(mocks.getActiveServices).toHaveBeenCalledWith('org-42')
  })
})
