import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  userFindFirst: vi.fn(),
  getNoteDetail: vi.fn(),
  updateNote: vi.fn(),
  deleteNote: vi.fn(),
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
  getNoteDetail: mocks.getNoteDetail,
  updateNote: mocks.updateNote,
  deleteNote: mocks.deleteNote,
  NoteServiceError: class NoteServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'NoteServiceError'
    }
  },
}))

import { GET, PATCH, DELETE } from './route'
import { NoteServiceError } from '@seiton/db'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const mockCtx = { params: Promise.resolve({ noteId: 'note-1' }) }

const noteDetail = {
  id: 'note-1',
  title: '決済基盤',
  description: null,
  body: null,
  category: 'system',
  status: 'active',
  ownerTeam: { id: 'team-1', name: 'payment' },
  referenceUrl: null,
  admins: [{ user: { id: 'user-1', name: 'Taro', email: 'taro@example.com' }, createdAt: '2026-01-01T00:00:00Z' }],
  noteCredentials: [
    {
      createdAt: '2026-01-01T00:00:00Z',
      credential: {
        id: 'cred-1',
        service: { name: 'Stripe' },
        keyType: { name: 'API Key' },
        identifierHint: '1234',
        sensitivityLevel: 'high',
        rotationPeriodDays: 90,
        lastRotatedAt: null,
        status: 'active',
        nhiLinks: [],
      },
    },
  ],
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
}

function makeRequest(method: string, body?: unknown): NextRequest {
  return new Request('http://localhost/api/notes/note-1', {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }) as unknown as NextRequest
}

describe('GET /api/notes/:noteId', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
  })

  it('ノート詳細を返す', async () => {
    mocks.getNoteDetail.mockResolvedValue(noteDetail)

    const res = await GET(makeRequest('GET'), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.note.id).toBe('note-1')
    expect(body.note.ownerTeam).toEqual({ id: 'team-1', name: 'payment' })
    expect(body.note.credentials[0]).toMatchObject({
      id: 'cred-1',
      serviceName: 'Stripe',
      keyTypeName: 'API Key',
      sensitivityLevel: 'high',
      rotationPeriodDays: 90,
      locationCount: 0,
    })
    expect(body.note.admins[0]).toMatchObject({ userId: 'user-1', name: 'Taro' })
  })

  it('組織外のノートは 404 を返す', async () => {
    mocks.getNoteDetail.mockRejectedValue(new NoteServiceError('ノートが見つかりません', 'NOT_FOUND'))

    const res = await GET(makeRequest('GET'), mockCtx)
    expect(res.status).toBe(404)
  })
})

describe('PATCH /api/notes/:noteId', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
  })

  it('メタデータを更新する', async () => {
    mocks.updateNote.mockResolvedValue({ note: { id: 'note-1', ownerTeamId: 'team-1' }, effectiveValueChanged: true })

    const res = await PATCH(makeRequest('PATCH', { ownerTeamId: 'team-1' }), mockCtx)
    expect(res.status).toBe(200)
    expect(mocks.updateNote).toHaveBeenCalledWith(
      expect.objectContaining({
        noteId: 'note-1',
        requesterUserId: 'user-1',
        requesterRole: 'admin',
        updates: { ownerTeamId: 'team-1' },
      }),
    )
  })

  it('ノート管理者でない member はリソースレベルチェックで 403', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
    mocks.updateNote.mockRejectedValue(
      new NoteServiceError('このノートを変更する権限がありません', 'FORBIDDEN'),
    )

    const res = await PATCH(makeRequest('PATCH', { title: '新タイトル' }), mockCtx)
    expect(res.status).toBe(403)
    expect(mocks.updateNote).toHaveBeenCalledWith(
      expect.objectContaining({ requesterRole: 'member' }),
    )
  })

  it('アーカイブ解除の衝突で 409 を返す', async () => {
    mocks.updateNote.mockRejectedValue(
      new NoteServiceError('同じタイトルのノートが既に存在します', 'DUPLICATE_TITLE'),
    )

    const res = await PATCH(makeRequest('PATCH', { status: 'active' }), mockCtx)
    expect(res.status).toBe(409)
  })

  it('不正な category は 400 を返す', async () => {
    const res = await PATCH(makeRequest('PATCH', { category: 'bogus' }), mockCtx)
    expect(res.status).toBe(400)
    expect(mocks.updateNote).not.toHaveBeenCalled()
  })
})

describe('DELETE /api/notes/:noteId', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
  })

  it('org admin はノートを削除できる', async () => {
    mocks.deleteNote.mockResolvedValue({ deletedCredentialIds: [] })

    const res = await DELETE(makeRequest('DELETE'), mockCtx)
    expect(res.status).toBe(200)
  })

  it('member ロールは note:delete 権限がなく 403', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })

    const res = await DELETE(makeRequest('DELETE'), mockCtx)
    expect(res.status).toBe(403)
    expect(mocks.deleteNote).not.toHaveBeenCalled()
  })
})
