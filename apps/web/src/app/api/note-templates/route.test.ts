import { describe, it, expect, vi, beforeEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  userFindFirst: vi.fn(),
  listNoteTemplates: vi.fn(),
  createNoteTemplate: vi.fn(),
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
  listNoteTemplates: mocks.listNoteTemplates,
  createNoteTemplate: mocks.createNoteTemplate,
  NoteServiceError: class NoteServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'NoteServiceError'
    }
  },
  NoteTemplateServiceError: class NoteTemplateServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'NoteTemplateServiceError'
    }
  },
}))

import { GET, POST } from './route'
import { NoteTemplateServiceError } from '@seiton/db'
import { NOTE_TEMPLATE_PRESET } from '@seiton/shared'

const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1', role: 'admin' } }
const mockCtx = { params: Promise.resolve({}) }

function makeGetRequest(): NextRequest {
  return new Request('http://localhost/api/note-templates') as unknown as NextRequest
}

function makePostRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/note-templates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

describe('GET /api/note-templates', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })
  })

  it('プリセット + 組織のカスタムテンプレートを返す', async () => {
    mocks.listNoteTemplates.mockResolvedValue([
      { id: 'tpl-1', name: '監査用テンプレ', body: '## 監査観点\n' },
    ])

    const res = await GET(makeGetRequest(), mockCtx)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.templates).toHaveLength(2)
    expect(body.templates[0]).toMatchObject({
      id: NOTE_TEMPLATE_PRESET.id,
      name: NOTE_TEMPLATE_PRESET.name,
      isPreset: true,
    })
    expect(body.templates[1]).toMatchObject({ id: 'tpl-1', isPreset: false })
  })
})

describe('POST /api/note-templates', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.userFindFirst.mockResolvedValue({ role: 'admin' })
  })

  it('テンプレートを作成して 201 を返す', async () => {
    mocks.createNoteTemplate.mockResolvedValue({ id: 'tpl-1', name: '監査用テンプレ' })

    const res = await POST(makePostRequest({ name: '監査用テンプレ', body: '## 監査観点\n' }), mockCtx)
    expect(res.status).toBe(201)
    expect(mocks.createNoteTemplate).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', name: '監査用テンプレ' }),
    )
  })

  it('member ロールは note:manage_templates 権限がなく 403', async () => {
    mocks.userFindFirst.mockResolvedValue({ role: 'member' })

    const res = await POST(makePostRequest({ name: 'x', body: '' }), mockCtx)
    expect(res.status).toBe(403)
    expect(mocks.createNoteTemplate).not.toHaveBeenCalled()
  })

  it('プリセットと同名は 409 を返す', async () => {
    const res = await POST(makePostRequest({ name: NOTE_TEMPLATE_PRESET.name, body: '' }), mockCtx)
    expect(res.status).toBe(409)
    expect(mocks.createNoteTemplate).not.toHaveBeenCalled()
  })

  it('同名テンプレートが存在する場合 409 を返す', async () => {
    mocks.createNoteTemplate.mockRejectedValue(
      new NoteTemplateServiceError('同じ名前のテンプレートが既に存在します', 'DUPLICATE_NAME'),
    )

    const res = await POST(makePostRequest({ name: '監査用テンプレ', body: '' }), mockCtx)
    expect(res.status).toBe(409)
  })

  it('name 未指定は 400 を返す', async () => {
    const res = await POST(makePostRequest({ body: 'no name' }), mockCtx)
    expect(res.status).toBe(400)
  })
})
