import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  userFindFirst: vi.fn(),
  getGitHubConfig: vi.fn(),
  syncTeamsFromGitHub: vi.fn(),
  appOptions: vi.fn(),
  getInstallationOctokit: vi.fn(),
  request: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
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
vi.mock('@seiton/shared', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@seiton/shared')>()),
  getGitHubConfig: mocks.getGitHubConfig,
}))
vi.mock('@octokit/app', () => ({
  App: function App(options: unknown) {
    mocks.appOptions(options)
    return { getInstallationOctokit: mocks.getInstallationOctokit }
  },
}))

import { GET, POST } from './route'

const URL = 'http://localhost/api/teams/sync-github'
const ctx = { params: Promise.resolve({}) }
const get = () => GET(new Request(URL) as unknown as NextRequest, ctx)
const post = (body: unknown) =>
  POST(
    new Request(URL, {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    }) as unknown as NextRequest,
    ctx,
  )

type Team = { name: string; description?: string | null }

/** GitHub の応答を決める。チームの一覧は per_page と page に従って分けて返す */
function stubGitHub(teams: Team[], account: unknown = { login: 'my-org', type: 'Organization' }) {
  mocks.request.mockImplementation(async (route: string, params: { org: string; per_page: number; page: number }) => {
    if (route === 'GET /app/installations/{installation_id}') return { data: { account } }
    if (route === 'GET /orgs/{org}/teams' && params.org === 'my-org') {
      return { data: teams.slice((params.page - 1) * params.per_page, params.page * params.per_page) }
    }
    throw new Error(`想定外のリクエスト: ${route}`)
  })
}

const RESULT = { created: 1, skipped: 0, createdTeams: [{ id: 't', name: 'Platform' }], skippedTeams: [] }

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })
  mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
  mocks.getGitHubConfig.mockReturnValue({ method: 'private_key', appId: '1', privateKey: 'line1\\nline2', installationId: 42 })
  mocks.getInstallationOctokit.mockResolvedValue({ request: mocks.request })
  mocks.syncTeamsFromGitHub.mockResolvedValue(RESULT)
  stubGitHub([{ name: 'Platform', description: '基盤' }, { name: 'Web' }])
})

describe('GET /api/teams/sync-github', () => {
  it('インストール先の Organization のチームを返す', async () => {
    const res = await get()

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      teams: [{ name: 'Platform', description: '基盤' }, { name: 'Web', description: null }],
    })
    expect(mocks.getInstallationOctokit).toHaveBeenCalledWith(42)
    // 環境変数には、改行を \n と書いた秘密鍵が入る
    expect(mocks.appOptions).toHaveBeenCalledWith({ appId: '1', privateKey: 'line1\nline2' })
  })

  it.each([100, 201])('%d 件のチームを、漏れも重複もなく返す', async (count) => {
    const names = Array.from({ length: count }, (_, i) => `team-${i}`)
    stubGitHub(names.map((name) => ({ name })))

    const { teams } = (await (await get()).json()) as { teams: Team[] }

    expect(teams.map(({ name }) => name)).toEqual(names)
  })
})

describe('POST /api/teams/sync-github', () => {
  const gitHubTeams = [{ name: 'Platform', description: '基盤' }, { name: 'Web', description: null }]
  const actor = { actorType: 'user', actorId: 'user-1' }

  it.each([
    ['すべて', { mode: 'all' }, undefined],
    ['選んだものだけ', { mode: 'selected', teamNames: ['Web'] }, ['Web']],
    // seiton のチーム名は 50 文字までだが、GitHub のチーム名はそれより長いことがある
    ['50 文字を超える名前', { mode: 'selected', teamNames: ['a'.repeat(51)] }, ['a'.repeat(51)]],
  ])('GitHub のチームを、ログイン中の人の組織に同期する（%s）', async (_, body, selectedTeamNames) => {
    const res = await post({ ...body, organizationId: 'org-other' })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(RESULT)
    expect(mocks.syncTeamsFromGitHub).toHaveBeenCalledExactlyOnceWith({
      organizationId: 'org-1', mode: body.mode, gitHubTeams, selectedTeamNames, actor,
    })
  })

  it.each([{}, { mode: 'selected' }, { mode: 'selected', teamNames: [] }, { mode: 'unknown' }])(
    '対象の指定が不正なら、GitHub に問い合わせずに 400 を返す: %o',
    async (body) => {
      expect((await post(body)).status).toBe(400)
      expect(mocks.request).not.toHaveBeenCalled()
    },
  )
})

describe.each([
  ['GET', get],
  ['POST', () => post({ mode: 'all' })],
])('%s でチームを取得できないとき', (_, call) => {
  it('member には 403 を返す', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })

    expect((await call()).status).toBe(403)
    expect(mocks.request).not.toHaveBeenCalled()
    expect(mocks.syncTeamsFromGitHub).not.toHaveBeenCalled()
  })

  it('GitHub App の設定がなければ 400 を返す', async () => {
    mocks.getGitHubConfig.mockReturnValue(null)

    expect((await call()).status).toBe(400)
    expect(mocks.syncTeamsFromGitHub).not.toHaveBeenCalled()
  })

  it.each([
    ['個人アカウントへのインストール', () => stubGitHub([], { login: 'someone', type: 'User' }), 'not an Organization'],
    ['インストール先が不明', () => stubGitHub([], null), 'not associated'],
    ['GitHub の失敗', () => mocks.request.mockRejectedValue(new Error('Bad credentials')), 'Bad credentials'],
  ])('%sでは、理由を付けて 502 を返し、0 件として同期しない', async (_label, arrange, message) => {
    arrange()

    const res = await call()

    expect(res.status).toBe(502)
    expect(await res.json()).toEqual({ error: expect.stringContaining(message) })
    expect(mocks.syncTeamsFromGitHub).not.toHaveBeenCalled()
  })
})
