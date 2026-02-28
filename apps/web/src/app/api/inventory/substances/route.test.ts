import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findMany: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      identitySubstances: { findMany: mocks.findMany },
    },
  },
  identitySubstances: {
    organizationId: 'organizationId',
    serviceName: 'serviceName',
    createdAt: 'createdAt',
  },
}))

import { GET } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }

function makeRequest(url: string): NextRequest {
  return new Request(url) as unknown as NextRequest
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
})
