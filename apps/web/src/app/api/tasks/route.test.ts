import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  select: vi.fn(),
  from: vi.fn(),
  leftJoin: vi.fn(),
  where: vi.fn(),
  auth: vi.fn(),
  findFirst: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  db: {
    select: mocks.select,
    query: {
      organizations: { findFirst: mocks.findFirst },
      users: { findFirst: vi.fn().mockResolvedValue({ role: 'admin' }) },
    },
  },
  identityLocations: { id: 'id', organizationId: 'org_id', deletedAt: 'deleted_at', identifier: 'identifier', serviceId: 'service_id', typeId: 'type_id', path: 'path', firstDetectedAt: 'first_detected_at' },
  identityCredentials: { id: 'id', organizationId: 'org_id', status: 'status', rotationPeriodDays: 'rotation_period_days', serviceId: 'service_id', keyTypeId: 'key_type_id', lastRotatedAt: 'last_rotated_at', createdAt: 'created_at', ownerTeamId: 'owner_team_id', identifierHint: 'identifier_hint' },
  nhiLinks: { id: 'id', locationId: 'location_id' },
  noteCredentials: { noteId: 'note_id', credentialId: 'credential_id' },
  notes: { id: 'id', status: 'status' },
  locationAdmins: { locationId: 'location_id', userId: 'user_id' },
  credentialAdmins: { credentialId: 'credential_id', userId: 'user_id' },
  teamMembers: { teamId: 'team_id', userId: 'user_id' },
  services: { id: 'id', name: 'name' },
  credentialKeyTypes: { id: 'id', name: 'name' },
  locationTypes: { id: 'id', name: 'name' },
  organizations: {},
  users: { id: 'id' },
}))

vi.mock('@/lib/auth', () => ({
  auth: mocks.auth,
}))

const { GET } = await import('./route')

function createRequest(url: string) {
  return new Request(url) as unknown as import('next/server').NextRequest
}

describe('GET /api/tasks', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue({
      user: { id: 'user-1', organizationId: 'org-1' },
    })
    mocks.findFirst.mockResolvedValue({ id: 'org-1' })
    // Default mock chain for select().from().innerJoin().innerJoin().where() and select().from().leftJoin().where()
    const whereResult = vi.fn().mockResolvedValue([])
    const chainResult = { where: whereResult, innerJoin: vi.fn(), leftJoin: vi.fn() }
    // innerJoin and leftJoin return the same chainable object
    chainResult.innerJoin.mockReturnValue(chainResult)
    chainResult.leftJoin.mockReturnValue(chainResult)
    const fromResult = { leftJoin: vi.fn().mockReturnValue(chainResult), innerJoin: vi.fn().mockReturnValue(chainResult), where: whereResult }
    mocks.from.mockReturnValue(fromResult)
    mocks.select.mockReturnValue({ from: mocks.from })
  })

  it('認証されていない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await GET(
      createRequest('http://localhost/api/tasks'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(401)
  })

  it('デフォルトで type=all として空のタスクリストを返す', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tasks).toEqual([])
    expect(body.counts).toEqual({ all: 0, unlinked: 0, rotation_due: 0, note_unattached: 0 })
  })

  it('type=note_unattached のリクエストが正常に処理される', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?type=note_unattached'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tasks).toEqual([])
    expect(body.counts).toEqual({ all: 0, unlinked: 0, rotation_due: 0, note_unattached: 0 })
  })

  it('myTask=true&type=note_unattached のリクエストが正常に処理される', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?type=note_unattached&myTask=true'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tasks).toEqual([])
  })

  it('不正な type パラメータの場合 400 を返す', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?type=invalid'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(400)
  })

  it('myTask=true のリクエストが正常に処理される', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?myTask=true'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tasks).toEqual([])
    expect(body.counts).toEqual({ all: 0, unlinked: 0, rotation_due: 0, note_unattached: 0 })
  })

  it('myTask=true&type=unlinked のリクエストが正常に処理される', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?type=unlinked&myTask=true'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tasks).toEqual([])
  })

  it('myTask=false の場合は通常のフィルタリングと同じ', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?myTask=false'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tasks).toEqual([])
  })
})
