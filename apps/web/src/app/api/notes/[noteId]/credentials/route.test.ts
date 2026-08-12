import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  userFindFirst: vi.fn(),
  addNoteCredentials: vi.fn(),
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
  addNoteCredentials: mocks.addNoteCredentials,
  NoteServiceError: class NoteServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'NoteServiceError'
    }
  },
}))

import { POST } from './route'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const mockCtx = { params: Promise.resolve({ noteId: 'note-1' }) }

function makePostRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/notes/note-1/credentials', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

describe('POST /api/notes/:noteId/credentials', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
  })

  it('Credential を一括追加し added / skipped を返す', async () => {
    mocks.addNoteCredentials.mockResolvedValue({ added: 1, skipped: 1, addedCredentialIds: ['cred-2'] })

    const res = await POST(makePostRequest({ credentialIds: ['cred-1', 'cred-2'] }), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body).toEqual({ added: 1, skipped: 1 })
  })

  it('空配列は 400 を返す', async () => {
    const res = await POST(makePostRequest({ credentialIds: [] }), mockCtx)
    expect(res.status).toBe(400)
    expect(mocks.addNoteCredentials).not.toHaveBeenCalled()
  })

  it('201 件以上の一括追加は 400 を返す', async () => {
    const ids = Array.from({ length: 201 }, (_, i) => `cred-${i}`)
    const res = await POST(makePostRequest({ credentialIds: ids }), mockCtx)
    expect(res.status).toBe(400)
    expect(mocks.addNoteCredentials).not.toHaveBeenCalled()
  })
})
