import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findMany: vi.fn(),
  createSubstance: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      identitySubstances: { findMany: mocks.findMany },
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
    },
  },
  organizations: { id: 'id' },
  identitySubstances: {
    organizationId: 'organizationId',
    serviceName: 'serviceName',
    createdAt: 'createdAt',
    status: 'status',
  },
  createSubstance: mocks.createSubstance,
  SubstanceServiceError: class extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
    }
  },
}))

import { GET, POST } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }

function makeRequest(url: string, options?: RequestInit): NextRequest {
  return new Request(url, options) as unknown as NextRequest
}

const mockCtx = { params: Promise.resolve({}) }

describe('GET /api/inventory/substances', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.findMany.mockResolvedValue([])
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await GET(makeRequest('http://localhost/api/inventory/substances'), mockCtx)

    expect(res.status).toBe(401)
  })

  it('空の一覧を返す', async () => {
    mocks.findMany.mockResolvedValue([])

    const res = await GET(makeRequest('http://localhost/api/inventory/substances'), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ items: [] })
  })

  it('Substance 一覧を設置場所数付きで返す', async () => {
    mocks.findMany.mockResolvedValue([
      {
        id: 'sub-1',
        serviceName: 'Deploy Bot',
        keyType: 'pat',
        purpose: 'CI/CD',
        ownerTeamName: 'Platform',
        sensitivityLevel: 'high',
        lastRotatedAt: '2024-01-01T00:00:00Z',
        rotationPeriodDays: 90,
        status: 'active',
        createdAt: '2024-01-01T00:00:00Z',
        nhiLinks: [
          {
            location: {
              risks: [{ severity: 'high' }, { severity: 'medium' }],
            },
          },
          {
            location: {
              risks: [],
            },
          },
        ],
        risks: [],
      },
    ])

    const res = await GET(makeRequest('http://localhost/api/inventory/substances'), mockCtx)

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.items).toHaveLength(1)
    expect(body.items[0].locationCount).toBe(2)
    expect(body.items[0].highestRiskSeverity).toBe('high')
    expect(body.items[0].riskCount).toBe(2)
  })

  it('status=all で全件取得する', async () => {
    mocks.findMany.mockResolvedValue([])

    const res = await GET(
      makeRequest('http://localhost/api/inventory/substances?status=all'),
      mockCtx,
    )

    expect(res.status).toBe(200)
  })
})

describe('POST /api/inventory/substances', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  it('バリデーションエラーで 400 を返す', async () => {
    const res = await POST(
      makeRequest('http://localhost/api/inventory/substances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keyType: 'pat' }), // serviceName 欠落
      }),
      mockCtx,
    )

    expect(res.status).toBe(400)
  })

  it('Substance を作成して 201 を返す', async () => {
    mocks.createSubstance.mockResolvedValue({
      id: 'sub-new',
      serviceName: 'New Service',
      keyType: 'api_key',
    })

    const res = await POST(
      makeRequest('http://localhost/api/inventory/substances', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ serviceName: 'New Service', keyType: 'api_key' }),
      }),
      mockCtx,
    )

    expect(res.status).toBe(201)
    const body = await res.json()
    expect(body.substance.serviceName).toBe('New Service')
    expect(mocks.createSubstance).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        serviceName: 'New Service',
        keyType: 'api_key',
        actorType: 'user',
        actorId: 'user-1',
      }),
    )
  })
})
