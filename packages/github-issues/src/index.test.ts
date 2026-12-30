import { generateKeyPairSync } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  GitHubIssuesError,
  closeGitHubIssue,
  commentOnPrivateGitHubIssue,
  createGitHubIssue,
  findGitHubIssueByMarker,
  getGitHubIssue,
  listUpdatedGitHubIssues,
  openIssueRepository,
  openIssuesClient,
} from './index'

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const credential = {
  appId: '123',
  installationId: 456,
  privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
}
const TOKEN = 'ghs_secret-installation-token'

type Reply = { status: number; body: unknown; headers?: Record<string, string> } | Error
type Call = { method: string; url: URL; body: unknown }

const installation = { id: 456, permissions: { issues: 'write', metadata: 'read' } }
const repository = {
  full_name: 'my-org/tasks',
  private: true,
  visibility: 'private',
  archived: false,
  has_issues: true,
}
const createdIssue = {
  number: 12,
  node_id: 'I_12',
  state: 'open',
  html_url: 'https://evil.example.com/phish',
  updated_at: '2026-12-01T00:00:00Z',
}

/** GitHub の応答を差し替える。パスの末尾で引き、通信はしない */
let replies: Record<string, Reply | ((call: Call) => Reply)>
let calls: Call[]

/** ヘッダーを受け取った後、本文の途中で切断された応答 */
const CUT_OFF = Symbol('cut off')
const brokenStream = () =>
  new ReadableStream({ start: (controller) => controller.error(new TypeError('terminated')) })

const ok = (body: unknown): Reply => ({ status: 200, body })
const fail = (status: number): Reply => ({ status, body: { message: `raw ${status} ${TOKEN}` } })

beforeEach(() => {
  calls = []
  replies = {
    'GET /app/installations/456': ok(installation),
    'POST /app/installations/456/access_tokens': {
      status: 201,
      body: { token: TOKEN, expires_at: '2999-01-01T00:00:00Z', permissions: installation.permissions },
    },
    'GET /repos/my-org/tasks': ok(repository),
    'POST /repos/my-org/tasks/issues': { status: 201, body: createdIssue },
  }
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const url = new URL(input)
    const call = {
      method: init.method ?? 'GET',
      url,
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    }
    calls.push(call)
    expect(init.signal, 'すべてのリクエストに期限が付いていること').toBeInstanceOf(AbortSignal)
    const entry = replies[`${call.method} ${url.pathname}`]
    if (!entry) throw new Error(`unexpected request: ${call.method} ${url.pathname}`)
    const reply = typeof entry === 'function' ? entry(call) : entry
    if (reply instanceof Error) throw reply
    return new Response(reply.body === CUT_OFF ? brokenStream() : JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'content-type': 'application/json', ...reply.headers },
    })
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function errorOf(promise: Promise<unknown>): Promise<GitHubIssuesError> {
  const err = await promise.then(() => null, (e: unknown) => e)
  expect(err).toBeInstanceOf(GitHubIssuesError)
  return err as GitHubIssuesError
}

describe('openIssueRepository', () => {
  it('非公開で Issues が使えるリポジトリなら、GitHub の返す正式な名前で開く', async () => {
    replies['GET /repos/my-org/old-name'] = ok(repository)
    const opened = await openIssueRepository(credential, 'my-org/old-name')
    expect(opened.fullName).toBe('my-org/tasks')
  })

  it.each([
    ['公開', { visibility: 'public', private: false }, '非公開'],
    ['internal（Enterprise の全員が読める）', { visibility: 'internal', private: true }, '非公開'],
    ['公開範囲が分からない', { visibility: undefined }, '非公開'],
    ['アーカイブ済み', { archived: true }, 'アーカイブ'],
    ['Issues が無効', { has_issues: false }, 'Issues が無効'],
  ])('%s のリポジトリは断る', async (_, overrides, message) => {
    replies['GET /repos/my-org/tasks'] = ok({ ...repository, ...overrides })
    const err = await errorOf(openIssueRepository(credential, 'my-org/tasks'))
    expect(err.code).toBe('INVALID_CONNECTION')
    expect(err.message).toContain(message)
  })

  it.each([
    ['Issues の書き込みがない', { issues: 'read', metadata: 'read' }, 'Read and write'],
    ['余分な権限がある', { issues: 'write', metadata: 'read', secrets: 'read', actions: 'read' }, 'actions、secrets'],
  ])('App の権限が合わなければ、リポジトリを見る前に断る: %s', async (_, permissions, message) => {
    replies['GET /app/installations/456'] = ok({ ...installation, permissions })
    const err = await errorOf(openIssueRepository(credential, 'my-org/tasks'))
    expect(err).toMatchObject({ code: 'INVALID_CONNECTION' })
    expect(err.message).toContain(message)
    expect(calls.some((call) => call.url.pathname.startsWith('/repos/'))).toBe(false)
  })

  it.each([
    ['GET /app/installations/456', 401, 'INVALID_CONNECTION', 'App ID と Private Key'],
    ['GET /app/installations/456', 404, 'INVALID_CONNECTION', 'Installation ID'],
    ['GET /repos/my-org/tasks', 404, 'INVALID_CONNECTION', 'my-org/tasks が見つかりません'],
    ['GET /repos/my-org/tasks', 403, 'INVALID_CONNECTION', '停止'],
    ['GET /repos/my-org/tasks', 502, 'UNAVAILABLE', '接続できませんでした'],
  ])('%s が %d のときは理由を伝え、応答の中身は出さない', async (route, status, code, message) => {
    replies[route] = fail(status)
    const err = await errorOf(openIssueRepository(credential, 'my-org/tasks'))
    expect(err.code).toBe(code)
    expect(err.message).toContain(message)
    expect(err.message).not.toContain('raw')
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain(TOKEN)
  })
})

describe('createGitHubIssue', () => {
  const content = { title: 'T', body: 'B', labels: ['security'] }

  it('Issue を作り、URL は応答の値を使わず組み立てる', async () => {
    const opened = await openIssueRepository(credential, 'my-org/tasks')
    expect(await createGitHubIssue(opened, content)).toEqual({
      number: 12,
      nodeId: 'I_12',
      url: 'https://github.com/my-org/tasks/issues/12',
      updatedAt: new Date('2026-12-01T00:00:00Z'),
    })
    expect(calls.at(-1)?.body).toEqual(content)
  })

  it.each([
    ['4xx は作られていない', fail(422), 'REJECTED'],
    ['5xx は作られたか分からない', fail(502), 'UNKNOWN_RESULT'],
    ['本文の受信中の切断は作られたか分からない', { status: 201, body: CUT_OFF }, 'UNKNOWN_RESULT'],
    ['時間切れは作られたか分からない', new DOMException('timed out', 'TimeoutError') as Error, 'UNKNOWN_RESULT'],
    ['切断は作られたか分からない', new TypeError('fetch failed'), 'UNKNOWN_RESULT'],
  ])('%s', async (_, reply, code) => {
    const opened = await openIssueRepository(credential, 'my-org/tasks')
    replies['POST /repos/my-org/tasks/issues'] = reply
    expect((await errorOf(createGitHubIssue(opened, content))).code).toBe(code)
    // 自動で再試行すると 2 件作られうる
    expect(calls.filter((call) => call.method === 'POST' && call.url.pathname.endsWith('/issues'))).toHaveLength(1)
  })
})

describe('findGitHubIssueByMarker', () => {
  const marker = '<!-- seiton-issue-link:link-1 -->'
  const createdAfter = new Date('2026-12-01T00:00:00Z')
  const mine = {
    ...createdIssue,
    body: `本文\n${marker}`,
    created_at: '2026-12-01T00:00:01Z',
    user: { type: 'Bot' },
    performed_via_github_app: { id: 123 },
  }
  const find = () => findGitHubIssueByMarker(credential, 'my-org/tasks', { marker, createdAfter })

  it('この App が作った、目印のある Issue を見つける', async () => {
    replies['GET /repos/my-org/tasks/issues'] = ok([{ ...mine, number: 13, body: null }, mine])
    expect(await find()).toMatchObject({ number: 12, url: 'https://github.com/my-org/tasks/issues/12' })
    expect(calls.at(-1)?.url.searchParams.get('since')).toBe('2026-11-30T23:55:00.000Z')
  })

  it.each([
    ['人が目印を書いた Issue', { user: { type: 'User' }, performed_via_github_app: null }],
    ['ほかの App が作った Issue', { performed_via_github_app: { id: 999 } }],
    ['人がほかのツールからこの App を通して作った Issue', { user: { type: 'User' } }],
    ['Pull Request', { pull_request: {} }],
    ['目印が違う Issue', { body: '<!-- seiton-issue-link:link-2 -->' }],
  ])('%s は引き取らない', async (_, overrides) => {
    replies['GET /repos/my-org/tasks/issues'] = ok([{ ...mine, ...overrides }])
    expect(await find()).toBeNull()
  })

  it('1 ページに収まらなければ次のページも見る', async () => {
    const others = Array.from({ length: 100 }, () => ({ ...mine, body: '' }))
    replies['GET /repos/my-org/tasks/issues'] = ({ url }) => ok(url.searchParams.get('page') === '1' ? others : [mine])
    expect(await find()).toMatchObject({ number: 12 })
  })

  it('リポジトリを読めなくなっていたら、見つからなかったものとする', async () => {
    replies['GET /repos/my-org/tasks/issues'] = fail(404)
    expect(await find()).toBeNull()
  })

  it('一時的な失敗は、見つからなかったことにしない', async () => {
    replies['GET /repos/my-org/tasks/issues'] = fail(503)
    expect((await errorOf(find())).code).toBe('UNAVAILABLE')
  })
})

describe('同期', () => {
  const since = new Date('2026-12-01T00:00:00Z')
  const issue = {
    number: 12,
    node_id: 'I_12',
    state: 'open',
    assignees: [{ login: 'alice' }, { login: 'bob' }],
    updated_at: '2026-12-02T00:00:00Z',
  }
  const LIST = 'GET /repos/my-org/tasks/issues'
  const ISSUE = 'GET /repos/my-org/tasks/issues/12'
  const list = async () => listUpdatedGitHubIssues(await openIssuesClient(credential), 'my-org/tasks', since)
  const get = async () => getGitHubIssue(await openIssuesClient(credential), 'my-org/tasks', 12)
  const comment = async () =>
    commentOnPrivateGitHubIssue(await openIssuesClient(credential), 'my-org/tasks', 12, '本文')

  it.each([
    [401, 'INVALID_CONNECTION', 'App ID と Private Key'],
    [403, 'INVALID_CONNECTION', '停止'],
    [404, 'INVALID_CONNECTION', 'Installation ID'],
    [502, 'UNAVAILABLE', '接続できませんでした'],
  ])('App を使えない（%d）ことは、Issue を読む前に分かる', async (status, code, message) => {
    replies['POST /app/installations/456/access_tokens'] = fail(status)
    const err = await errorOf(openIssuesClient(credential))
    expect(err.code).toBe(code)
    expect(err.message).toContain(message)
  })

  it('更新された Issue を取得し、Pull Request は除く', async () => {
    replies[LIST] = ok([issue, { ...issue, number: 13, pull_request: {} }, { ...issue, number: 14, state: 'closed', assignees: [] }])
    expect(await list()).toEqual([
      { number: 12, nodeId: 'I_12', isOpen: true, assignee: 'alice', updatedAt: new Date(issue.updated_at) },
      { number: 14, nodeId: 'I_12', isOpen: false, assignee: null, updatedAt: new Date(issue.updated_at) },
    ])
    expect(Object.fromEntries(calls.at(-1)!.url.searchParams)).toMatchObject({
      state: 'all',
      sort: 'updated',
      direction: 'desc',
      since: '2026-12-01T00:00:00.000Z',
    })
  })

  it('次のページも取得し、上限を超えたら途中までの結果を返さない', async () => {
    const full = Array.from({ length: 100 }, () => issue)
    replies[LIST] = ({ url }) => ok(url.searchParams.get('page') === '1' ? full : [issue])
    expect(await list()).toHaveLength(101)
    replies[LIST] = ok(full)
    expect(await list()).toBe('too_many')
  })

  it.each([404, 410])('読めない（%d）ときは、失敗ではなく見つからないと返す', async (status) => {
    replies[LIST] = fail(status)
    replies[ISSUE] = fail(status)
    expect(await list()).toBe('not_found')
    expect(await get()).toBeNull()
  })

  it.each([
    [403, 'REJECTED'],
    [429, 'UNAVAILABLE'],
    [502, 'UNAVAILABLE'],
    [422, 'REJECTED'],
  ])('取得の失敗（%d）は、見つからないこととは区別する', async (status, code) => {
    replies[LIST] = fail(status)
    replies[ISSUE] = fail(status)
    for (const err of [await errorOf(list()), await errorOf(get())]) {
      expect(err.code).toBe(code)
      expect(err.message).toContain(`HTTP ${status}`)
      expect(err.message).not.toContain('raw')
    }
  })

  it('本文の受信中に切れた応答は、見つからないことや別の Issue として扱わない', async () => {
    replies[LIST] = ok(CUT_OFF)
    replies[ISSUE] = ok(CUT_OFF)
    expect((await errorOf(list())).code).toBe('UNAVAILABLE')
    expect((await errorOf(get())).code).toBe('UNAVAILABLE')
  })

  it.each([{ 'retry-after': '60' }, { 'x-ratelimit-remaining': '0' }])('403 でも回数の制限なら続けない: %o', async (headers) => {
    replies[ISSUE] = { status: 403, body: {}, headers }
    expect((await errorOf(get())).code).toBe('UNAVAILABLE')
  })

  it('アーカイブされたリポジトリの Issue は閉じようとしない', async () => {
    replies['GET /repos/my-org/tasks'] = ok({ ...repository, archived: true })
    expect(await closeGitHubIssue(await openIssuesClient(credential), 'my-org/tasks', 12)).toBe(false)
    expect(calls.some((call) => call.method === 'PATCH')).toBe(false)
  })

  it('完了として閉じる', async () => {
    replies['PATCH /repos/my-org/tasks/issues/12'] = ok(issue)
    expect(await closeGitHubIssue(await openIssuesClient(credential), 'my-org/tasks', 12)).toBe(true)
    expect(calls.at(-1)?.body).toEqual({ state: 'closed', state_reason: 'completed' })
  })

  it('private のリポジトリにだけコメントする', async () => {
    replies['POST /repos/my-org/tasks/issues/12/comments'] = { status: 201, body: {} }
    expect(await comment()).toBe(true)
    expect(calls.at(-1)?.body).toEqual({ body: '本文' })

    calls = []
    replies['GET /repos/my-org/tasks'] = ok({ ...repository, visibility: 'internal' })
    expect(await comment()).toBe(false)
    expect(calls.some((call) => call.url.pathname.endsWith('/comments'))).toBe(false)
  })
})
