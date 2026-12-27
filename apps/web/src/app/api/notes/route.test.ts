import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  userFindFirst: vi.fn(),
  listNotes: vi.fn(),
  createNote: vi.fn(),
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
  listNotes: mocks.listNotes,
  createNote: mocks.createNote,
  NoteServiceError: class NoteServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'NoteServiceError'
    }
  },
}))

import { GET, POST } from './route'
import { NoteServiceError } from '@seiton/db'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const mockCtx = { params: Promise.resolve({}) }

function makeGetRequest(query = ''): NextRequest {
  return new Request(`http://localhost/api/notes${query}`) as unknown as NextRequest
}

function makePostRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/notes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

describe('GET /api/notes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
  })

  it('セッションがない場合 401 を返す', async () => {
    mocks.auth.mockResolvedValue(null)
    const res = await GET(makeGetRequest(), mockCtx)
    expect(res.status).toBe(401)
  })

  it('ノート一覧を返す', async () => {
    mocks.listNotes.mockResolvedValue({
      notes: [{ id: 'note-1', title: '決済基盤', credentialCount: 3, locationCount: 8 }],
      total: 1,
      page: 1,
      perPage: 50,
    })

    const res = await GET(makeGetRequest(), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.notes).toHaveLength(1)
    expect(body.total).toBe(1)
    expect(mocks.listNotes).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1' }),
    )
  })

  it('クエリパラメータをサービスに引き渡す', async () => {
    mocks.listNotes.mockResolvedValue({ notes: [], total: 0, page: 1, perPage: 50 })

    const res = await GET(makeGetRequest('?q=決済&status=all&category=system&page=2'), mockCtx)
    expect(res.status).toBe(200)
    expect(mocks.listNotes).toHaveBeenCalledWith(
      expect.objectContaining({ q: '決済', status: 'all', category: 'system', page: 2 }),
    )
  })

  it('不正な status は 400 を返す', async () => {
    const res = await GET(makeGetRequest('?status=bogus'), mockCtx)
    expect(res.status).toBe(400)
  })
})

describe('POST /api/notes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
  })

  it('ノートを作成して 201 を返す', async () => {
    mocks.createNote.mockResolvedValue({ id: 'note-1', title: '決済基盤' })

    const res = await POST(makePostRequest({
      title: '決済基盤',
      category: 'system',
      credentialIds: ['cred-1'],
    }), mockCtx)

    expect(res.status).toBe(201)
    expect(mocks.createNote).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        title: '決済基盤',
        createdByUserId: 'user-1',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    )
  })

  it('member ロールでも作成できる（note:create は member にも開放）', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.createNote.mockResolvedValue({ id: 'note-1', title: '決済基盤' })

    const res = await POST(makePostRequest({ title: '決済基盤' }), mockCtx)
    expect(res.status).toBe(201)
  })

  it('title 未指定は 400 を返す', async () => {
    const res = await POST(makePostRequest({ description: 'no title' }), mockCtx)
    expect(res.status).toBe(400)
    expect(mocks.createNote).not.toHaveBeenCalled()
  })

  it('active な同名ノートが存在する場合 409 を返す', async () => {
    mocks.createNote.mockRejectedValue(
      new NoteServiceError('同じタイトルのノートが既に存在します', 'DUPLICATE_TITLE'),
    )

    const res = await POST(makePostRequest({ title: '決済基盤' }), mockCtx)
    expect(res.status).toBe(409)
  })

  it('組織外の Credential を指定した場合 404 を返す', async () => {
    mocks.createNote.mockRejectedValue(
      new NoteServiceError('Credential が見つかりません', 'NOT_FOUND'),
    )

    const res = await POST(makePostRequest({ title: '決済基盤', credentialIds: ['cred-x'] }), mockCtx)
    expect(res.status).toBe(404)
  })
})
