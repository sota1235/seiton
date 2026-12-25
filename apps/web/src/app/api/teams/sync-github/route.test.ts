import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  userFindFirst: vi.fn(),
  loadGitHubTeams: vi.fn(),
  syncTeamsFromGitHub: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@/lib/github-teams', () => ({ loadGitHubTeams: mocks.loadGitHubTeams }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.userFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  syncTeamsFromGitHub: mocks.syncTeamsFromGitHub,
}))

import { GET, POST } from './route'

const ADMIN_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const MEMBER_SESSION = { user: { id: 'user-2', organizationId: 'org-1', role: 'member' } }
const mockCtx = { params: Promise.resolve({}) }

const GITHUB_TEAMS = [
  { name: 'platform', description: 'Platform team' },
  { name: 'security', description: null },
]
const SYNC_RESULT = {
  created: 2,
  skipped: 0,
  createdTeams: [
    { id: 'team-1', name: 'platform' },
    { id: 'team-2', name: 'security' },
  ],
  skippedTeams: [],
}

function makeGetRequest(): NextRequest {
  return new Request('http://localhost/api/teams/sync-github') as unknown as NextRequest
}

function makePostRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/teams/sync-github', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.mockResolvedValue(ADMIN_SESSION)
  mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
  mocks.loadGitHubTeams.mockResolvedValue({ ok: true, teams: GITHUB_TEAMS })
  mocks.syncTeamsFromGitHub.mockResolvedValue(SYNC_RESULT)
})

describe('GET /api/teams/sync-github', () => {
  it('セッションがない場合 401 を返し、GitHub へは問い合わせない', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await GET(makeGetRequest(), mockCtx)

    expect(res.status).toBe(401)
    expect(mocks.loadGitHubTeams).not.toHaveBeenCalled()
  })

  it('member ロールの場合 403 を返し、GitHub へは問い合わせない', async () => {
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })

    const res = await GET(makeGetRequest(), mockCtx)

    expect(res.status).toBe(403)
    expect(mocks.loadGitHubTeams).not.toHaveBeenCalled()
  })

  it('セッションの組織の GitHub インテグレーションからチームを取得して返す', async () => {
    const res = await GET(makeGetRequest(), mockCtx)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ teams: GITHUB_TEAMS })
    expect(mocks.loadGitHubTeams).toHaveBeenCalledWith('org-1')
  })

  it('組織はセッションから決め、リクエストで指定された組織は使わない', async () => {
    const request = new Request('http://localhost/api/teams/sync-github?organizationId=org-victim', {
      headers: { 'x-organization-id': 'org-victim' },
    }) as unknown as NextRequest

    await GET(request, mockCtx)

    expect(mocks.loadGitHubTeams).toHaveBeenCalledTimes(1)
    expect(mocks.loadGitHubTeams).toHaveBeenCalledWith('org-1')
  })

  it('GitHub インテグレーションが未接続なら、その理由を 400 で返す', async () => {
    mocks.loadGitHubTeams.mockResolvedValue({
      ok: false,
      status: 400,
      error: 'GitHub インテグレーションが接続されていません。',
    })

    const res = await GET(makeGetRequest(), mockCtx)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'GitHub インテグレーションが接続されていません。' })
  })

  it('GitHub からの取得に失敗したら、その理由を 502 で返す', async () => {
    mocks.loadGitHubTeams.mockResolvedValue({ ok: false, status: 502, error: '取得できませんでした' })

    const res = await GET(makeGetRequest(), mockCtx)

    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: '取得できませんでした' })
  })
})

describe('POST /api/teams/sync-github', () => {
  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await POST(makePostRequest({ mode: 'all' }), mockCtx)

    expect(res.status).toBe(401)
    expect(mocks.syncTeamsFromGitHub).not.toHaveBeenCalled()
  })

  it('member ロールの場合 403 を返す', async () => {
    mocks.auth.mockResolvedValue(MEMBER_SESSION)
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })

    const res = await POST(makePostRequest({ mode: 'all' }), mockCtx)

    expect(res.status).toBe(403)
    expect(mocks.loadGitHubTeams).not.toHaveBeenCalled()
    expect(mocks.syncTeamsFromGitHub).not.toHaveBeenCalled()
  })

  it.each([
    ['mode が無い', {}],
    ['未知の mode', { mode: 'everything' }],
    ['selected なのに teamNames が無い', { mode: 'selected' }],
    ['selected なのに teamNames が空', { mode: 'selected', teamNames: [] }],
  ])('バリデーションエラー（%s）の場合 400 を返す', async (_label, body) => {
    const res = await POST(makePostRequest(body), mockCtx)

    expect(res.status).toBe(400)
    expect(mocks.loadGitHubTeams).not.toHaveBeenCalled()
    expect(mocks.syncTeamsFromGitHub).not.toHaveBeenCalled()
  })

  it('セッションの組織の GitHub から取得したチームを、その組織に同期する', async () => {
    const res = await POST(makePostRequest({ mode: 'all' }), mockCtx)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(SYNC_RESULT)
    expect(mocks.loadGitHubTeams).toHaveBeenCalledWith('org-1')
    expect(mocks.syncTeamsFromGitHub).toHaveBeenCalledWith({
      organizationId: 'org-1',
      mode: 'all',
      gitHubTeams: GITHUB_TEAMS,
      selectedTeamNames: undefined,
      actorType: 'user',
      actorId: 'user-1',
    })
  })

  it('選択して同期する場合は、選ばれた名前だけを渡す', async () => {
    await POST(makePostRequest({ mode: 'selected', teamNames: ['security'] }), mockCtx)

    expect(mocks.syncTeamsFromGitHub).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'selected',
        gitHubTeams: GITHUB_TEAMS,
        selectedTeamNames: ['security'],
      }),
    )
  })

  it('同期するチームの内容はリクエストから受け取らず、GitHub から取り直したものを使う', async () => {
    await POST(
      makePostRequest({
        mode: 'all',
        gitHubTeams: [{ name: 'injected', description: 'from client' }],
        organizationId: 'org-victim',
      }),
      mockCtx,
    )

    expect(mocks.syncTeamsFromGitHub).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', gitHubTeams: GITHUB_TEAMS }),
    )
  })

  it('GitHub から取得できなければ、何も同期せずに理由を返す', async () => {
    mocks.loadGitHubTeams.mockResolvedValue({
      ok: false,
      status: 400,
      error: 'GitHub インテグレーションが接続されていません。',
    })

    const res = await POST(makePostRequest({ mode: 'all' }), mockCtx)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'GitHub インテグレーションが接続されていません。' })
    expect(mocks.syncTeamsFromGitHub).not.toHaveBeenCalled()
  })
})
