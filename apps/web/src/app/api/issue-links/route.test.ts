import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => {
  class IssueLinkError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
    }
  }
  return {
    auth: vi.fn(),
    userFindFirst: vi.fn(),
    unlinkIssue: vi.fn(),
    createIssueForSubject: vi.fn(),
    CreateIssueError: class extends Error {
      constructor(message: string, public readonly code = 'NOT_CREATABLE') {
        super(message)
      }
    },
    IssueLinkError,
  }
})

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
  unlinkIssue: mocks.unlinkIssue,
  IssueLinkError: mocks.IssueLinkError,
}))
vi.mock('@/lib/create-issue', () => ({
  createIssueForSubject: mocks.createIssueForSubject,
  CreateIssueError: mocks.CreateIssueError,
}))

import { GitHubIssuesError } from '@seiton/github-issues'
import { POST } from './route'
import { DELETE } from './[id]/route'

const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/issue-links', {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'Content-Type': 'application/json' },
    }) as unknown as NextRequest,
    { params: Promise.resolve({}) },
  )
const remove = () =>
  DELETE(new Request('http://localhost/api/issue-links/link-1', { method: 'DELETE' }) as unknown as NextRequest, {
    params: Promise.resolve({ id: 'link-1' }),
  })
const actor = { actorType: 'user', actorId: 'user-1' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })
  mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
  mocks.createIssueForSubject.mockResolvedValue({ id: 'link-1', number: '12' })
})

describe('POST /api/issue-links', () => {
  const body = { subjectType: 'credential', subjectId: 'cred-1' }

  it('セッションの組織と利用者で Issue を作る', async () => {
    const res = await post({ ...body, organizationId: 'org-other' })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ issueLink: { id: 'link-1', number: '12' } })
    expect(mocks.createIssueForSubject).toHaveBeenCalledWith({
      organizationId: 'org-1',
      subject: { type: 'credential', id: 'cred-1' },
      actor,
    })
  })

  it('対象の指定が不正なら 400 を返す', async () => {
    expect((await post({ subjectType: 'note', subjectId: 'n' })).status).toBe(400)
    expect(mocks.createIssueForSubject).not.toHaveBeenCalled()
  })

  it.each([
    ['接続の設定が不正', new GitHubIssuesError('理由', 'INVALID_CONNECTION'), 400],
    ['GitHub に断られた', new GitHubIssuesError('理由', 'REJECTED'), 502],
    ['作れたか分からない', new GitHubIssuesError('理由', 'UNKNOWN_RESULT'), 502],
    ['作れる状態ではない', new mocks.CreateIssueError('理由'), 409],
    ['すでにある', new mocks.IssueLinkError('理由', 'ALREADY_LINKED'), 409],
    // まとめて作成するときに残りを止められるよう、対象だけの問題（404・409）と分ける
    ['接続していない', new mocks.CreateIssueError('理由', 'NOT_CONNECTED'), 400],
    ['作る間に切断された', new mocks.IssueLinkError('理由', 'NOT_CONNECTED'), 400],
    ['対象がない', new mocks.IssueLinkError('理由', 'NOT_FOUND'), 404],
  ])('%sときは理由を返す', async (_, err, status) => {
    mocks.createIssueForSubject.mockRejectedValue(err)
    const res = await post(body)
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error: '理由' })
  })
})

describe('DELETE /api/issue-links/[id]', () => {
  it('セッションの組織の紐付けを外す', async () => {
    expect((await remove()).status).toBe(204)
    expect(mocks.unlinkIssue).toHaveBeenCalledWith({ organizationId: 'org-1', linkId: 'link-1', actor })
  })
})
