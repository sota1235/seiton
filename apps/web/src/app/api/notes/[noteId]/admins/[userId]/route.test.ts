import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  userFindFirst: vi.fn(),
  removeNoteAdmin: vi.fn(),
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
  removeNoteAdmin: mocks.removeNoteAdmin,
  NoteServiceError: class NoteServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'NoteServiceError'
    }
  },
}))

import { DELETE } from './route'
import { NoteServiceError } from '@seiton/db'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const mockCtx = { params: Promise.resolve({ noteId: 'note-1', userId: 'user-2' }) }

function makeDeleteRequest(): NextRequest {
  return new Request('http://localhost/api/notes/note-1/admins/user-2', {
    method: 'DELETE',
  }) as unknown as NextRequest
}

describe('DELETE /api/notes/:noteId/admins/:userId', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
  })

  it('管理者を削除する', async () => {
    mocks.removeNoteAdmin.mockResolvedValue(undefined)

    const res = await DELETE(makeDeleteRequest(), mockCtx)
    expect(res.status).toBe(200)
    expect(mocks.removeNoteAdmin).toHaveBeenCalledWith(
      expect.objectContaining({ noteId: 'note-1', userId: 'user-2', organizationId: 'org-1' }),
    )
  })

  it('最後の 1 人の管理者は削除できず 400 を返す', async () => {
    mocks.removeNoteAdmin.mockRejectedValue(
      new NoteServiceError('最後の管理者は削除できません', 'LAST_ADMIN'),
    )

    const res = await DELETE(makeDeleteRequest(), mockCtx)
    expect(res.status).toBe(400)
  })
})
