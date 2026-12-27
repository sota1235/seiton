import { generateKeyPairSync } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import {
  auditLogs,
  credentialKeyTypes,
  db,
  identityCredentials,
  integrations,
  issueLinks,
  organizations,
  services,
  unlinkIssue,
  users,
} from '@seiton/db'

/** 同期の判定は DB の状態に強く依存するため、実 DB と、メモリ上の GitHub で確かめる */

const mocks = vi.hoisted(() => ({ readGitHubIssuesCredential: vi.fn() }))
vi.mock('@seiton/credentials-db/reader', () => mocks)

import { syncIssues } from './issue-sync'

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const credential = {
  type: 'github_issues',
  appId: '123',
  installationId: 456,
  privateKey: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string,
}

const MINUTE_MS = 60 * 1000
const HOUR_MS = 60 * MINUTE_MS
const REPO = 'my-org/tasks'

type FakeIssue = {
  number: number
  node_id: string
  state: string
  state_reason?: string
  assignees: { login: string }[]
  updated_at: string
  created_at: string
  body?: string
  user?: { type: string }
  performed_via_github_app?: { id: number }
}

/** メモリ上の GitHub。failures に「メソッド パス」を入れると、その応答に置き換わる */
let github: {
  issues: Map<number, FakeIssue>
  comments: { number: number; body: string }[]
  visibility: string
  archived?: boolean
  failures: Record<string, number>
  calls: string[]
  onRequest?: (call: string) => Promise<void>
}

function fakeIssue(number: number, overrides: Partial<FakeIssue> = {}): FakeIssue {
  const now = new Date().toISOString()
  return { number, node_id: `I_${number}`, state: 'open', assignees: [], updated_at: now, created_at: now, ...overrides }
}

function respond(method: string, url: URL, body: Record<string, unknown>): { status: number; body: unknown } {
  const path = url.pathname
  if (path === '/app/installations/456/access_tokens') {
    return {
      status: 201,
      body: { token: 't', expires_at: '2999-01-01T00:00:00Z', permissions: { issues: 'write', metadata: 'read' } },
    }
  }
  if (path === `/repos/${REPO}`) return { status: 200, body: { full_name: REPO, visibility: github.visibility, archived: github.archived ?? false } }
  if (path === `/repos/${REPO}/issues`) {
    const since = new Date(url.searchParams.get('since')!)
    return { status: 200, body: [...github.issues.values()].filter((issue) => new Date(issue.updated_at) >= since) }
  }
  const match = /\/issues\/(\d+)(\/comments)?$/.exec(path)
  const issue = path.startsWith(`/repos/${REPO}/`) && match ? github.issues.get(Number(match[1])) : undefined
  if (!issue) return { status: 404, body: {} }
  if (match?.[2]) {
    github.comments.push({ number: issue.number, body: String(body['body']) })
    return { status: 201, body: {} }
  }
  if (method === 'PATCH') Object.assign(issue, body, { updated_at: new Date().toISOString() })
  return { status: 200, body: issue }
}

let org: { organizationId: string; integrationId: string; userId: string; serviceId: string; keyTypeId: string }

async function setupOrg() {
  const [organizationId, integrationId, userId, serviceId, keyTypeId] = Array.from({ length: 5 }, () => createId()) as [
    string, string, string, string, string,
  ]
  await db.insert(organizations).values({ id: organizationId, name: 'itest', domain: `${organizationId}.example.com` })
  await db.insert(users).values({ id: userId, organizationId, email: `${userId}@example.com`, name: 'itest' })
  await db.insert(integrations).values({
    id: integrationId,
    organizationId,
    type: 'github_issues',
    displayName: 'GitHub Issues',
    config: { issueRepository: REPO },
  })
  await db.insert(services).values({ id: serviceId, organizationId, name: 'Svc' })
  await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'API Key' })
  return { organizationId, integrationId, userId, serviceId, keyTypeId }
}

/** 廃止予定（要対応）の Credential と、その Issue の紐付け */
async function seedLink(number: number, overrides: Partial<typeof issueLinks.$inferInsert> = {}) {
  const credentialId = createId()
  const id = createId()
  const { organizationId, serviceId, keyTypeId } = org
  await db.insert(identityCredentials).values({ id: credentialId, organizationId, serviceId, keyTypeId, plannedAction: 'revoke' })
  await db.insert(issueLinks).values({
    id,
    organizationId,
    integrationId: org.integrationId,
    subjectType: 'credential',
    credentialId,
    status: 'open',
    externalContainer: REPO,
    externalId: String(number),
    externalNodeId: `I_${number}`,
    externalUrl: `https://github.com/${REPO}/issues/${number}`,
    createdBy: org.userId,
    ...overrides,
  })
  return { id, credentialId }
}

const resolve = (credentialId: string) =>
  db.update(identityCredentials).set({ plannedAction: null }).where(eq(identityCredentials.id, credentialId))
const linkOf = async (id: string) => (await db.select().from(issueLinks).where(eq(issueLinks.id, id)))[0]
const syncErrorOf = async () =>
  (await db.select().from(integrations).where(eq(integrations.id, org.integrationId)))[0]?.lastError
const patches = () => github.calls.filter((call) => call.startsWith('PATCH'))

beforeEach(async () => {
  org = await setupOrg()
  github = { issues: new Map(), comments: [], visibility: 'private', failures: {}, calls: [] }
  // 同じ DB に残っているほかの接続は、認証情報なしとして扱う
  mocks.readGitHubIssuesCredential.mockImplementation(async (integrationId: string) =>
    integrationId === org.integrationId ? credential : null,
  )
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const url = new URL(input)
    const call = `${init.method ?? 'GET'} ${url.pathname}`
    github.calls.push(call)
    await github.onRequest?.(call)
    const failure = github.failures[call]
    const reply = failure
      ? { status: failure, body: {} }
      : respond(init.method ?? 'GET', url, typeof init.body === 'string' && init.body ? JSON.parse(init.body) : {})
    return new Response(JSON.stringify(reply.body), {
      status: reply.status,
      headers: { 'content-type': 'application/json' },
    })
  })
})

afterEach(async () => {
  await db.update(integrations).set({ status: 'disconnected' }).where(eq(integrations.id, org.integrationId))
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Issue → seiton', () => {
  it('状態と担当者を取り込み、閉じられても未解消なら紐付けを残して開き直さない', async () => {
    const link = await seedLink(1)
    github.issues.set(1, fakeIssue(1, { state: 'closed', assignees: [{ login: 'alice' }] }))
    await syncIssues()
    expect(await linkOf(link.id)).toMatchObject({ status: 'closed', externalAssignee: 'alice', endedAt: null })
    expect(patches()).toEqual([])
  })

  it('2 回目からは一覧で取得し、個別には取りに行かない', async () => {
    const link = await seedLink(1)
    github.issues.set(1, fakeIssue(1))
    await syncIssues()
    github.calls = []
    github.issues.set(1, fakeIssue(1, { state: 'closed' }))
    await syncIssues()
    expect((await linkOf(link.id))?.status).toBe('closed')
    expect(github.calls).toContain(`GET /repos/${REPO}/issues`)
    expect(github.calls).not.toContain(`GET /repos/${REPO}/issues/1`)
  })

  it('1 日以上取得できていない Issue は個別に確かめ、なくなっていれば確認できないとする', async () => {
    const stale = await seedLink(1, { lastSyncedAt: new Date(Date.now() - 25 * HOUR_MS) })
    const fresh = await seedLink(2, { lastSyncedAt: new Date(Date.now() - HOUR_MS) })
    await syncIssues()
    expect(await linkOf(stale.id)).toMatchObject({ status: 'unavailable', endedAt: null })
    expect((await linkOf(fresh.id))?.status).toBe('open')
  })

  it('番号が同じでも別の Issue なら、状態を取り込まず、解消しても閉じない', async () => {
    const link = await seedLink(1)
    github.issues.set(1, fakeIssue(1, { node_id: 'I_other', assignees: [{ login: 'mallory' }] }))
    await syncIssues()
    expect(await linkOf(link.id)).toMatchObject({ status: 'unavailable', externalAssignee: null })
    await resolve(link.credentialId)
    await syncIssues()
    expect(patches()).toEqual([])
    expect(github.comments).toEqual([])
  })

  it('リポジトリを読めなくなったら確認できないとし、読めるようになれば元に戻す', async () => {
    const link = await seedLink(1, { lastSyncedAt: new Date(Date.now() - HOUR_MS) })
    github.issues.set(1, fakeIssue(1, { updated_at: '2026-01-01T00:00:00Z' }))
    github.failures[`GET /repos/${REPO}/issues`] = 404
    await syncIssues()
    expect((await linkOf(link.id))?.status).toBe('unavailable')
    github.failures = {}
    await syncIssues()
    expect((await linkOf(link.id))?.status).toBe('open')
  })
})

describe('seiton → Issue', () => {
  it('解消したら完了として閉じ、コメントは 1 回だけ付けて、監査ログに残す', async () => {
    const link = await seedLink(1)
    github.issues.set(1, fakeIssue(1))
    await resolve(link.credentialId)
    await syncIssues()
    await syncIssues()

    expect(github.issues.get(1)).toMatchObject({ state: 'closed', state_reason: 'completed' })
    expect(github.comments).toMatchObject([{ number: 1, body: expect.stringContaining('解消を確認') }])
    expect(await linkOf(link.id)).toMatchObject({ status: 'closed', endReason: 'resolved' })
    const logs = await db.select().from(auditLogs).where(and(
      eq(auditLogs.organizationId, org.organizationId),
      eq(auditLogs.resourceId, link.credentialId),
    ))
    expect(logs).toMatchObject([
      { action: 'issue_link.end', actorType: 'system', before: { endReason: 'resolved', isIssueClosed: true } },
    ])
  })

  it('対応が必要なままなら閉じない', async () => {
    const link = await seedLink(1)
    github.issues.set(1, fakeIssue(1))
    await syncIssues()
    expect(patches()).toEqual([])
    expect((await linkOf(link.id))?.endedAt).toBeNull()
  })

  it('人が先に閉じていれば、Issue には何もせず同期を終える', async () => {
    const link = await seedLink(1)
    github.issues.set(1, fakeIssue(1, { state: 'closed' }))
    await resolve(link.credentialId)
    await syncIssues()
    expect(patches()).toEqual([])
    expect(github.comments).toEqual([])
    expect((await linkOf(link.id))?.endReason).toBe('resolved')
  })

  it('対象が削除されたら、解消として扱わず、開いたままコメントする', async () => {
    const link = await seedLink(1)
    github.issues.set(1, fakeIssue(1))
    await db.delete(identityCredentials).where(eq(identityCredentials.id, link.credentialId))
    await syncIssues()
    expect(github.issues.get(1)?.state).toBe('open')
    expect(github.comments).toMatchObject([{ number: 1, body: expect.stringContaining('削除された') }])
    expect((await linkOf(link.id))?.endReason).toBe('subject_deleted')
  })

  it('private でなくなったリポジトリには、コメントせず閉じるだけにする', async () => {
    const link = await seedLink(1)
    github.issues.set(1, fakeIssue(1))
    github.visibility = 'public'
    await resolve(link.credentialId)
    await syncIssues()
    expect(github.issues.get(1)?.state).toBe('closed')
    expect(github.comments).toEqual([])
  })

  it('アーカイブされたリポジトリでは、閉じられないまま同期を終える', async () => {
    const link = await seedLink(1)
    github.issues.set(1, fakeIssue(1))
    github.archived = true
    await resolve(link.credentialId)
    await syncIssues()
    expect(patches()).toEqual([])
    expect(github.comments).toEqual([])
    expect(await linkOf(link.id)).toMatchObject({ status: 'open', endReason: 'resolved' })
    expect(await syncErrorOf()).toBeNull()
  })

  it('解消と判定した後に記録が削除されたら、閉じない', async () => {
    const link = await seedLink(1, { lastSyncedAt: new Date() })
    github.issues.set(1, fakeIssue(1))
    await resolve(link.credentialId)
    github.onRequest = async (call) => {
      if (call !== `GET /repos/${REPO}/issues/1`) return
      await db.delete(identityCredentials).where(eq(identityCredentials.id, link.credentialId))
    }
    await syncIssues()
    expect(patches()).toEqual([])
    expect((await linkOf(link.id))?.endReason).toBe('subject_deleted')
  })

  it('閉じる直前に人が紐付けを外していたら、Issue に触らない', async () => {
    const link = await seedLink(1, { lastSyncedAt: new Date() })
    github.issues.set(1, fakeIssue(1))
    await resolve(link.credentialId)
    github.onRequest = async (call) => {
      if (call !== `GET /repos/${REPO}/issues/1`) return
      await unlinkIssue({
        organizationId: org.organizationId,
        linkId: link.id,
        actor: { actorType: 'user', actorId: org.userId },
      })
    }
    await syncIssues()
    expect(patches()).toEqual([])
    expect((await linkOf(link.id))?.endReason).toBe('unlinked')
  })
})

describe('失敗したとき', () => {
  it('取得に失敗したら何も判定せず、理由を接続に残し、次に成功したら消す', async () => {
    const link = await seedLink(1, { lastSyncedAt: new Date(Date.now() - HOUR_MS) })
    github.issues.set(1, fakeIssue(1))
    await resolve(link.credentialId)
    github.failures[`GET /repos/${REPO}/issues`] = 502
    await syncIssues()
    expect(await linkOf(link.id)).toMatchObject({ status: 'open', endedAt: null })
    expect(patches()).toEqual([])
    expect(await syncErrorOf()).toContain('HTTP 502')

    github.failures = {}
    await syncIssues()
    expect((await linkOf(link.id))?.endReason).toBe('resolved')
    expect(await syncErrorOf()).toBeNull()
  })

  it('1 件だけ断られても、ほかの Issue は閉じる。断られたものは次にやり直す', async () => {
    const rejected = await seedLink(1)
    const other = await seedLink(2)
    github.issues.set(1, fakeIssue(1)).set(2, fakeIssue(2))
    await resolve(rejected.credentialId)
    await resolve(other.credentialId)
    github.failures[`PATCH /repos/${REPO}/issues/1`] = 422
    await syncIssues()
    expect(await linkOf(rejected.id)).toMatchObject({ endedAt: null, lastError: expect.stringContaining('HTTP 422') })
    expect((await linkOf(other.id))?.endReason).toBe('resolved')

    github.failures = {}
    await syncIssues()
    expect(await linkOf(rejected.id)).toMatchObject({ endReason: 'resolved', lastError: null })
  })

  it('更新が多すぎて個別に取得している途中で失敗したら、一部だけを保存しない', async () => {
    const lastSyncedAt = new Date(Date.now() - HOUR_MS)
    const links = [await seedLink(1, { lastSyncedAt }), await seedLink(2, { lastSyncedAt })]
    // 一覧の上限（100 件 × 20 ページ）を必ず超えるよう、どのページにも 100 件を返す
    for (let number = 1; number <= 100; number++) github.issues.set(number, fakeIssue(number, { state: 'closed' }))
    github.failures[`GET /repos/${REPO}/issues/2`] = 502
    await syncIssues()
    for (const { id } of links) expect(await linkOf(id)).toMatchObject({ status: 'open', lastSyncedAt })

    github.failures = {}
    await syncIssues()
    for (const { id } of links) expect((await linkOf(id))?.status).toBe('closed')
  })

  it('照合に失敗しても、ほかのリポジトリの同期は続ける', async () => {
    const creating = await seedLink(0, {
      status: 'creating',
      externalContainer: 'my-org/blocked',
      externalId: null,
      createdAt: new Date(Date.now() - HOUR_MS),
    })
    const link = await seedLink(1)
    github.issues.set(1, fakeIssue(1, { state: 'closed' }))
    github.failures['GET /repos/my-org/blocked/issues'] = 451
    await syncIssues()
    expect((await linkOf(creating.id))?.status).toBe('creating')
    expect((await linkOf(link.id))?.status).toBe('closed')
    expect(await syncErrorOf()).not.toBeNull()
  })

  it('コメントに失敗しても、同期は終わったものとする', async () => {
    const link = await seedLink(1)
    github.issues.set(1, fakeIssue(1))
    await resolve(link.credentialId)
    github.failures[`POST /repos/${REPO}/issues/1/comments`] = 502
    await syncIssues()
    expect((await linkOf(link.id))?.endReason).toBe('resolved')
    expect(await syncErrorOf()).toBeNull()
  })

  it('App を使えなければ、直し方の分かる理由を接続に残す', async () => {
    github.failures['POST /app/installations/456/access_tokens'] = 404
    await syncIssues()
    expect(await syncErrorOf()).toContain('Installation ID')
  })

  it('動いている間に呼ばれたら、二重に動かさない', async () => {
    const [first, second] = await Promise.all([syncIssues(), syncIssues()])
    expect(first.skipped).toBe(false)
    expect(second).toEqual({ synced: 0, failed: 0, skipped: true })
  })
})

describe('作成の成否が分からない紐付け', () => {
  const creating = (minutesAgo: number) =>
    seedLink(0, {
      status: 'creating',
      externalId: null,
      externalNodeId: null,
      externalUrl: null,
      createdAt: new Date(Date.now() - minutesAgo * MINUTE_MS),
    })

  it('10 分たっても見つからなければ消し、それより前は触らない', async () => {
    const old = await creating(11)
    const recent = await creating(1)
    await syncIssues()
    expect(await linkOf(old.id)).toBeUndefined()
    expect((await linkOf(recent.id))?.status).toBe('creating')
  })

  it('作成されていれば引き取る', async () => {
    const link = await creating(11)
    github.issues.set(7, fakeIssue(7, {
      body: `本文\n<!-- seiton-issue-link:${link.id} -->`,
      user: { type: 'Bot' },
      performed_via_github_app: { id: 123 },
    }))
    await syncIssues()
    expect(await linkOf(link.id)).toMatchObject({
      status: 'open',
      externalId: '7',
      externalUrl: `https://github.com/${REPO}/issues/7`,
      endedAt: null,
    })
  })
})
