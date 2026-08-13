import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findFirst: vi.fn(),
  getUnlinkedTasks: vi.fn(),
  getRotationDueTasks: vi.fn(),
  getNoteUnattachedTasks: vi.fn(),
  countUnlinkedTasks: vi.fn(),
  countRotationDueTasks: vi.fn(),
  countNoteUnattachedTasks: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: mocks.findFirst },
      users: { findFirst: vi.fn().mockResolvedValue({ role: 'admin' }) },
    },
  },
  organizations: {},
  users: { id: 'id' },
}))

vi.mock('./task-queries', () => ({
  getUnlinkedTasks: mocks.getUnlinkedTasks,
  getRotationDueTasks: mocks.getRotationDueTasks,
  getNoteUnattachedTasks: mocks.getNoteUnattachedTasks,
  countUnlinkedTasks: mocks.countUnlinkedTasks,
  countRotationDueTasks: mocks.countRotationDueTasks,
  countNoteUnattachedTasks: mocks.countNoteUnattachedTasks,
}))

vi.mock('@/lib/auth', () => ({
  auth: mocks.auth,
}))

const { GET } = await import('./route')

const unlinkedTask = {
  taskType: 'unlinked',
  locationId: 'loc-1',
  identifier: 'ghp_****abcd',
  serviceName: 'GitHub',
  typeName: 'Repository',
  path: 'org/repo',
  firstDetectedAt: '2026-01-01T00:00:00.000Z',
}

const rotationDueTask = {
  taskType: 'rotation_due',
  credentialId: 'cred-1',
  serviceName: 'Stripe',
  keyTypeName: 'API Key',
  lastRotatedAt: null,
  rotationPeriodDays: 90,
  createdAt: '2026-01-01T00:00:00.000Z',
}

const noteUnattachedTask = {
  taskType: 'note_unattached',
  credentialId: 'cred-2',
  serviceName: 'AWS',
  keyTypeName: 'IAM Access Key',
  identifierHint: 'abcd',
  createdAt: '2026-02-01T00:00:00.000Z',
}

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
    mocks.getUnlinkedTasks.mockResolvedValue([unlinkedTask])
    mocks.getRotationDueTasks.mockResolvedValue([rotationDueTask])
    mocks.getNoteUnattachedTasks.mockResolvedValue([noteUnattachedTask])
    mocks.countUnlinkedTasks.mockResolvedValue(5)
    mocks.countRotationDueTasks.mockResolvedValue(7)
    mocks.countNoteUnattachedTasks.mockResolvedValue(9)
  })

  it('認証されていない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await GET(
      createRequest('http://localhost/api/tasks'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(401)
  })

  it('不正な type パラメータの場合 400 を返す', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?type=invalid'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(400)
  })

  it('type=all で全種別の行を結合し、counts は行数から算出する', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tasks).toEqual([unlinkedTask, rotationDueTask, noteUnattachedTask])
    expect(body.counts).toEqual({ all: 3, unlinked: 1, rotation_due: 1, note_unattached: 1 })
    // 全種別の行を取得しているため件数専用クエリは呼ばれない
    expect(mocks.countUnlinkedTasks).not.toHaveBeenCalled()
    expect(mocks.countRotationDueTasks).not.toHaveBeenCalled()
    expect(mocks.countNoteUnattachedTasks).not.toHaveBeenCalled()
  })

  it('type=note_unattached は該当行のみ返し、他タイプは件数専用クエリを使う', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?type=note_unattached'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tasks).toEqual([noteUnattachedTask])
    // タスクカードが依存するフィールドが落ちていないことを確認する
    expect(body.tasks[0]).toMatchObject({
      taskType: 'note_unattached',
      credentialId: 'cred-2',
      serviceName: 'AWS',
      keyTypeName: 'IAM Access Key',
      identifierHint: 'abcd',
    })
    expect(body.counts).toEqual({ all: 13, unlinked: 5, rotation_due: 7, note_unattached: 1 })
    expect(mocks.getUnlinkedTasks).not.toHaveBeenCalled()
    expect(mocks.getRotationDueTasks).not.toHaveBeenCalled()
    expect(mocks.countNoteUnattachedTasks).not.toHaveBeenCalled()
  })

  it('type=rotation_due は該当行のみ返す', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?type=rotation_due'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tasks).toEqual([rotationDueTask])
    expect(body.counts).toEqual({ all: 15, unlinked: 5, rotation_due: 1, note_unattached: 9 })
  })

  it('myTask=true の場合は userId が各クエリに渡される', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?myTask=true'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    expect(mocks.getUnlinkedTasks).toHaveBeenCalledWith('org-1', 'user-1')
    expect(mocks.getRotationDueTasks).toHaveBeenCalledWith('org-1', 'user-1')
    expect(mocks.getNoteUnattachedTasks).toHaveBeenCalledWith('org-1', 'user-1')
  })

  it('myTask=false の場合は userId を渡さない', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?myTask=false'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    expect(mocks.getUnlinkedTasks).toHaveBeenCalledWith('org-1', undefined)
    expect(mocks.getRotationDueTasks).toHaveBeenCalledWith('org-1', undefined)
    expect(mocks.getNoteUnattachedTasks).toHaveBeenCalledWith('org-1', undefined)
  })

  it('myTask=true&type=note_unattached は件数専用クエリにも userId が渡される', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?type=note_unattached&myTask=true'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    expect(mocks.getNoteUnattachedTasks).toHaveBeenCalledWith('org-1', 'user-1')
    expect(mocks.countUnlinkedTasks).toHaveBeenCalledWith('org-1', 'user-1')
    expect(mocks.countRotationDueTasks).toHaveBeenCalledWith('org-1', 'user-1')
  })
})
