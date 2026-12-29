import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  findFirst: vi.fn(),
  getUnlinkedTasks: vi.fn(),
  getRotationDueTasks: vi.fn(),
  getExpiredTasks: vi.fn(),
  getExpiringSoonTasks: vi.fn(),
  getNoteUnattachedTasks: vi.fn(),
  getRevokePendingTasks: vi.fn(),
  getIssuerDeadTasks: vi.fn(),
  getIssuerMissingTasks: vi.fn(),
  getLinksAllDeadTasks: vi.fn(),
  getDeadKeyDeployedTasks: vi.fn(),
  countUnlinkedTasks: vi.fn(),
  countRotationDueTasks: vi.fn(),
  countExpiredTasks: vi.fn(),
  countExpiringSoonTasks: vi.fn(),
  countNoteUnattachedTasks: vi.fn(),
  countRevokePendingTasks: vi.fn(),
  countIssuerDeadTasks: vi.fn(),
  countIssuerMissingTasks: vi.fn(),
  countLinksAllDeadTasks: vi.fn(),
  countDeadKeyDeployedTasks: vi.fn(),
  getIntegrationDisconnectedTasks: vi.fn(),
  countIntegrationDisconnectedTasks: vi.fn(),
  getArchivedButPresentTasks: vi.fn(),
  countArchivedButPresentTasks: vi.fn(),
  getLeakedTasks: vi.fn(),
  userFindFirst: vi.fn(),
  findIssueIntegration: vi.fn(),
  listOpenIssueLinks: vi.fn(),
  listInputRequests: vi.fn(),
  canSendInputRequests: vi.fn(),
}))

vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: mocks.findFirst },
      users: { findFirst: mocks.userFindFirst },
    },
  },
  organizations: {},
  users: { id: 'id' },
  getUnlinkedTasks: mocks.getUnlinkedTasks,
  getRotationDueTasks: mocks.getRotationDueTasks,
  getExpiredTasks: mocks.getExpiredTasks,
  getExpiringSoonTasks: mocks.getExpiringSoonTasks,
  getNoteUnattachedTasks: mocks.getNoteUnattachedTasks,
  getRevokePendingTasks: mocks.getRevokePendingTasks,
  getIssuerDeadTasks: mocks.getIssuerDeadTasks,
  getIssuerMissingTasks: mocks.getIssuerMissingTasks,
  getLinksAllDeadTasks: mocks.getLinksAllDeadTasks,
  getDeadKeyDeployedTasks: mocks.getDeadKeyDeployedTasks,
  countUnlinkedTasks: mocks.countUnlinkedTasks,
  countRotationDueTasks: mocks.countRotationDueTasks,
  countExpiredTasks: mocks.countExpiredTasks,
  countExpiringSoonTasks: mocks.countExpiringSoonTasks,
  countNoteUnattachedTasks: mocks.countNoteUnattachedTasks,
  countRevokePendingTasks: mocks.countRevokePendingTasks,
  countIssuerDeadTasks: mocks.countIssuerDeadTasks,
  countIssuerMissingTasks: mocks.countIssuerMissingTasks,
  countLinksAllDeadTasks: mocks.countLinksAllDeadTasks,
  countDeadKeyDeployedTasks: mocks.countDeadKeyDeployedTasks,
  getIntegrationDisconnectedTasks: mocks.getIntegrationDisconnectedTasks,
  countIntegrationDisconnectedTasks: mocks.countIntegrationDisconnectedTasks,
  getArchivedButPresentTasks: mocks.getArchivedButPresentTasks,
  countArchivedButPresentTasks: mocks.countArchivedButPresentTasks,
  getLeakedTasks: mocks.getLeakedTasks,
  findIssueIntegration: mocks.findIssueIntegration,
  listOpenIssueLinks: mocks.listOpenIssueLinks,
  listInputRequests: mocks.listInputRequests,
}))

vi.mock('@/lib/input-request', () => ({ canSendInputRequests: mocks.canSendInputRequests }))

vi.mock('@/lib/auth', () => ({
  auth: mocks.auth,
}))

const { GET } = await import('./route')
const { TASK_TYPES } = await import('@/lib/task-types')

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

const expiredTask = {
  taskType: 'expired',
  credentialId: 'cred-10',
  serviceName: 'Cloudflare',
  keyTypeName: 'Account API Token',
  identifierHint: 'token-1',
  issuerExpiresAt: '2026-01-01T00:00:00.000Z',
}

const expiringSoonTask = {
  taskType: 'expiring_soon',
  credentialId: 'cred-11',
  serviceName: 'Cloudflare',
  keyTypeName: 'Account API Token',
  identifierHint: 'token-2',
  rotationDueAt: null,
  issuerExpiresAt: '2027-01-01T00:00:00.000Z',
}

const noteUnattachedTask = {
  taskType: 'note_unattached',
  credentialId: 'cred-2',
  serviceName: 'AWS',
  keyTypeName: 'IAM Access Key',
  identifierHint: 'abcd',
  createdAt: '2026-02-01T00:00:00.000Z',
}

const revokePendingTask = {
  taskType: 'revoke_pending',
  credentialId: 'cred-3',
  serviceName: 'Claude',
  keyTypeName: 'API Key',
  identifierHint: 'igAA',
  createdAt: '2026-03-01T00:00:00.000Z',
}

const issuerDeadTask = {
  taskType: 'issuer_dead',
  credentialId: 'cred-4',
  serviceName: 'Claude',
  keyTypeName: 'API Key',
  identifierHint: 'igAB',
  issuerStatus: 'expired',
  activeLocationCount: 2,
}

const issuerMissingTask = {
  taskType: 'issuer_missing',
  credentialId: 'cred-5',
  serviceName: 'Claude',
  keyTypeName: 'API Key',
  identifierHint: 'igAC',
  issuerMissingSince: '2026-03-01T00:00:00.000Z',
}

const linksAllDeadTask = {
  taskType: 'links_all_dead',
  apiDisabledLocationCount: 0,
  credentialId: 'cred-6',
  serviceName: 'GitHub',
  keyTypeName: 'PAT (classic)',
  identifierHint: 'abcd',
  createdAt: '2026-03-01T00:00:00.000Z',
}

const deadKeyDeployedTask = {
  taskType: 'dead_key_deployed',
  locationId: 'loc-2',
  identifier: 'github_repo_secret:org/repo:API_KEY',
  serviceName: 'GitHub',
  typeName: 'Repository Secret',
  path: 'org/repo',
}

const integrationDisconnectedTask = {
  taskType: 'integration_disconnected',
  entity: 'location',
  entityId: 'loc-3',
  displayName: 'github_repo_secret:org/repo:OLD_KEY',
  serviceName: 'GitHub',
  integrationName: '旧 GitHub 連携',
}

const archivedButPresentTask = {
  taskType: 'archived_but_present',
  credentialId: 'cred-9',
  serviceName: 'Google Cloud',
  keyTypeName: 'Service Account Key',
  identifierHint: '60d3bf5b',
  issuerSyncedAt: '2026-09-01T00:00:00.000Z',
}

const leakedTask = { taskType: 'leaked', state: 'active', credentialId: 'cred-12', isDismissed: false }
const dismissedLeak = { ...leakedTask, credentialId: 'cred-13', isDismissed: true }

const COUNT_MOCKS = Object.keys(mocks).filter((name) => name.startsWith('count')) as (keyof typeof mocks)[]

/** 種別を取り違えたら分かるよう、種別ごとに違う件数を返す */
function mockDifferentCounts() {
  mocks.countUnlinkedTasks.mockResolvedValue(5)
  mocks.countRotationDueTasks.mockResolvedValue(7)
  mocks.countExpiringSoonTasks.mockResolvedValue(12)
  mocks.countExpiredTasks.mockResolvedValue(11)
  mocks.countNoteUnattachedTasks.mockResolvedValue(9)
  mocks.countRevokePendingTasks.mockResolvedValue(8)
  mocks.countIssuerDeadTasks.mockResolvedValue(2)
  mocks.countIssuerMissingTasks.mockResolvedValue(3)
  mocks.countLinksAllDeadTasks.mockResolvedValue(4)
  mocks.countDeadKeyDeployedTasks.mockResolvedValue(6)
  mocks.countIntegrationDisconnectedTasks.mockResolvedValue(13)
  mocks.countArchivedButPresentTasks.mockResolvedValue(10)
}

const DIFFERENT_COUNTS = {
  all: 91, leaked: 1, unlinked: 5, rotation_due: 7, expiring_soon: 12, expired: 11, note_unattached: 9, revoke_pending: 8,
  issuer_dead: 2, issuer_missing: 3, links_all_dead: 4, dead_key_deployed: 6, integration_disconnected: 13,
  archived_but_present: 10,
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
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
    mocks.findIssueIntegration.mockResolvedValue(undefined)
    mocks.listOpenIssueLinks.mockResolvedValue([])
    mocks.listInputRequests.mockResolvedValue([])
    mocks.canSendInputRequests.mockReturnValue(false)
    mocks.getLeakedTasks.mockResolvedValue({ open: [leakedTask], dismissed: [dismissedLeak] })
    mocks.getUnlinkedTasks.mockResolvedValue([unlinkedTask])
    mocks.getRotationDueTasks.mockResolvedValue([rotationDueTask])
    mocks.getExpiredTasks.mockResolvedValue([expiredTask])
    mocks.getExpiringSoonTasks.mockResolvedValue([expiringSoonTask])
    mocks.getNoteUnattachedTasks.mockResolvedValue([noteUnattachedTask])
    mocks.getRevokePendingTasks.mockResolvedValue([revokePendingTask])
    mocks.getIssuerDeadTasks.mockResolvedValue([issuerDeadTask])
    mocks.getIssuerMissingTasks.mockResolvedValue([issuerMissingTask])
    mocks.getLinksAllDeadTasks.mockResolvedValue([linksAllDeadTask])
    mocks.getDeadKeyDeployedTasks.mockResolvedValue([deadKeyDeployedTask])
    mocks.getIntegrationDisconnectedTasks.mockResolvedValue([integrationDisconnectedTask])
    mocks.getArchivedButPresentTasks.mockResolvedValue([archivedButPresentTask])
    // 行の取得と同じく 1 件ずつ。件数の対応を確かめるテストでは mockDifferentCounts を使う
    for (const name of COUNT_MOCKS) mocks[name].mockResolvedValue(1)
  })

  it('不正な type パラメータの場合 400 を返す', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?type=invalid'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(400)
  })

  it('type=all で全種別の行を種別の順に並べる', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tasks).toEqual([
      leakedTask,
      unlinkedTask,
      expiredTask,
      rotationDueTask,
      expiringSoonTask,
      noteUnattachedTask,
      revokePendingTask,
      issuerDeadTask,
      issuerMissingTask,
      linksAllDeadTask,
      deadKeyDeployedTask,
      integrationDisconnectedTask,
      archivedButPresentTask,
    ])
    expect(body.counts).toEqual({
      all: 13,
      ...Object.fromEntries(TASK_TYPES.map((type) => [type, 1])),
    })
    expect(body.pagination).toEqual({ page: 1, limit: 13, totalCount: 13, totalPages: 1 })
  })

  it('ページに入る種別だけを、入る範囲だけ取得する', async () => {
    mocks.countUnlinkedTasks.mockResolvedValue(25)
    mocks.countExpiredTasks.mockResolvedValue(3)
    mocks.countRotationDueTasks.mockResolvedValue(30)

    const res = await GET(createRequest('http://localhost/api/tasks?page=3&limit=10'), { params: Promise.resolve({}) })

    // 漏洩 1 件・未紐付け 25 件・期限切れ 3 件の後に、ローテーションの 1 件目が入る
    expect(mocks.getUnlinkedTasks).toHaveBeenCalledWith('org-1', undefined, { limit: 10, offset: 19 })
    expect(mocks.getExpiredTasks).toHaveBeenCalledWith('org-1', undefined, { limit: 4, offset: 0 })
    expect(mocks.getRotationDueTasks).toHaveBeenCalledWith('org-1', undefined, { limit: 1, offset: 0 })
    expect(mocks.getExpiringSoonTasks).not.toHaveBeenCalled()
    const body = await res.json()
    expect(body.tasks).toEqual([unlinkedTask, expiredTask, rotationDueTask])
    expect(body.pagination).toEqual({ page: 3, limit: 10, totalCount: 68, totalPages: 7 })

    // 前のページで終わった種別には問い合わせない
    mocks.getUnlinkedTasks.mockClear()
    await GET(createRequest('http://localhost/api/tasks?page=4&limit=10'), { params: Promise.resolve({}) })
    expect(mocks.getUnlinkedTasks).not.toHaveBeenCalled()
    expect(mocks.getRotationDueTasks).toHaveBeenLastCalledWith('org-1', undefined, { limit: 10, offset: 1 })
  })

  it('ページの指定がなければ、件数が多くても全件を取得する', async () => {
    mocks.countUnlinkedTasks.mockResolvedValue(300)

    const load = async (query: string) =>
      (await GET(createRequest(`http://localhost/api/tasks?${query}`), { params: Promise.resolve({}) })).json()

    expect((await load('type=unlinked')).pagination).toEqual({ page: 1, limit: 300, totalCount: 300, totalPages: 1 })
    expect(mocks.getUnlinkedTasks).toHaveBeenLastCalledWith('org-1', undefined, { limit: 300, offset: 0 })
    expect((await load('type=unlinked&page=2')).pagination).toEqual({ page: 2, limit: 20, totalCount: 300, totalPages: 15 })
    mocks.countUnlinkedTasks.mockResolvedValue(0)
    expect(await load('type=unlinked')).toMatchObject({ tasks: [], pagination: { totalPages: 0 } })
  })

  it('漏洩も区切って返し、対応不要にしたものを含めたときはその分もページ数に数える', async () => {
    const load = async (query: string) =>
      (await GET(createRequest(`http://localhost/api/tasks?${query}`), { params: Promise.resolve({}) })).json()

    expect(await load('type=leaked&includeDismissed=true&limit=1&page=2')).toMatchObject({
      tasks: [dismissedLeak],
      pagination: { totalCount: 2, totalPages: 2 },
    })
    expect(await load('type=leaked&limit=1&page=2')).toMatchObject({ tasks: [], pagination: { totalPages: 1 } })
  })

  it('不正なページの指定は 400 を返す', async () => {
    const res = await GET(createRequest('http://localhost/api/tasks?limit=101'), { params: Promise.resolve({}) })
    expect(res.status).toBe(400)
  })

  it('type=note_unattached は該当行のみ返し、他タイプは件数だけを取得する', async () => {
    mockDifferentCounts()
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
    expect(body.counts).toEqual(DIFFERENT_COUNTS)
    expect(mocks.getUnlinkedTasks).not.toHaveBeenCalled()
    expect(mocks.getRotationDueTasks).not.toHaveBeenCalled()
  })

  it('対応不要にした漏洩は、type=leaked で求められたときだけ返し、件数には含めない', async () => {
    const load = async (query: string) =>
      (await GET(createRequest(`http://localhost/api/tasks?${query}`), { params: Promise.resolve({}) })).json()

    expect(await load('type=leaked')).toMatchObject({ tasks: [leakedTask], hasDismissedLeaks: true })
    expect(await load('type=leaked&includeDismissed=true')).toMatchObject({
      tasks: [leakedTask, dismissedLeak],
      counts: { leaked: 1 },
    })
    expect((await load('type=all&includeDismissed=true')).tasks).not.toContainEqual(dismissedLeak)
    expect((await load('type=unlinked&includeDismissed=true')).tasks).toEqual([unlinkedTask])
  })

  it('type=rotation_due は該当行のみ返す', async () => {
    mockDifferentCounts()
    const res = await GET(
      createRequest('http://localhost/api/tasks?type=rotation_due'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.tasks).toEqual([rotationDueTask])
    expect(body.counts).toEqual(DIFFERENT_COUNTS)
  })

  it('myTask=true の場合は userId が各クエリに渡される', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?myTask=true'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    expect(mocks.getUnlinkedTasks).toHaveBeenCalledWith('org-1', 'user-1', expect.anything())
    expect(mocks.getRotationDueTasks).toHaveBeenCalledWith('org-1', 'user-1', expect.anything())
    expect(mocks.getNoteUnattachedTasks).toHaveBeenCalledWith('org-1', 'user-1', expect.anything())
    expect(mocks.getRevokePendingTasks).toHaveBeenCalledWith('org-1', 'user-1', expect.anything())
    expect(mocks.getDeadKeyDeployedTasks).toHaveBeenCalledWith('org-1', 'user-1', expect.anything())
  })

  it('myTask=false の場合は userId を渡さない', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?myTask=false'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    expect(mocks.getUnlinkedTasks).toHaveBeenCalledWith('org-1', undefined, expect.anything())
    expect(mocks.getRotationDueTasks).toHaveBeenCalledWith('org-1', undefined, expect.anything())
    expect(mocks.getNoteUnattachedTasks).toHaveBeenCalledWith('org-1', undefined, expect.anything())
  })

  it('myTask=true&type=note_unattached は件数専用クエリにも userId が渡される', async () => {
    const res = await GET(
      createRequest('http://localhost/api/tasks?type=note_unattached&myTask=true'),
      { params: Promise.resolve({}) },
    )

    expect(res.status).toBe(200)
    expect(mocks.getNoteUnattachedTasks).toHaveBeenCalledWith('org-1', 'user-1', expect.anything())
    expect(mocks.countUnlinkedTasks).toHaveBeenCalledWith('org-1', 'user-1')
    expect(mocks.countRotationDueTasks).toHaveBeenCalledWith('org-1', 'user-1')
  })

  it.each([
    ['接続済みで、更新できる人', { id: 'int-1' }, 'admin', true],
    ['未接続', undefined, 'admin', false],
  ])('Issue を操作できるか: %s', async (_, integration, role, expected) => {
    const links = [{ id: 'link-1', subjectType: 'credential', subjectId: 'cred-1', number: '12', url: 'u' }]
    mocks.findIssueIntegration.mockResolvedValue(integration)
    mocks.listOpenIssueLinks.mockResolvedValue(links)
    mocks.userFindFirst.mockResolvedValue({ role })

    const res = await GET(createRequest('http://localhost/api/tasks'), { params: Promise.resolve({}) })
    expect(await res.json()).toMatchObject({ canManageIssues: expected, issueLinks: links })
  })

  it.each([true, false])('Slack の設定が %s なら、入力を依頼できるかも同じ値になる', async (isConfigured) => {
    const requests = [{ locationId: 'loc-1', requestedToName: '鈴木', status: 'waiting', requestedAt: '2026-01-01' }]
    mocks.canSendInputRequests.mockReturnValue(isConfigured)
    mocks.listInputRequests.mockResolvedValue(requests)
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })

    const res = await GET(createRequest('http://localhost/api/tasks'), { params: Promise.resolve({}) })
    expect(await res.json()).toMatchObject({ canRequestInput: isConfigured, inputRequests: requests })
    expect(mocks.listInputRequests).toHaveBeenCalledWith('org-1')
  })
})
