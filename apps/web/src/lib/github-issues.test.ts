import { generateKeyPairSync } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GitHubIssuesCredentialPayload } from '@seiton/credentials-db'
import { GitHubIssuesError, createGitHubIssue, findGitHubIssueByMarker, openIssueRepository } from './github-issues'

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const credential: GitHubIssuesCredentialPayload = {
  type: 'github_issues',
  appId: '123',
  installationId: 456,
  privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
}
const TOKEN = 'ghs_secret-installation-token'

type Reply = { status: number; body: unknown } | Error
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
  html_url: 'https://evil.example.com/phish',
  updated_at: '2026-12-01T00:00:00Z',
}

/** GitHub の応答を差し替える。パスの末尾で引き、通信はしない */
let replies: Record<string, Reply | ((call: Call) => Reply)>
let calls: Call[]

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
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'content-type': 'application/json' },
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
  const content = { title: 'T', body: 'B' }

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
