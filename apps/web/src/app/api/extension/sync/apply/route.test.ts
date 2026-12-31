import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  applyCredentialSync: vi.fn(),
  findFirstUsers: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.findFirstUsers },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  applyCredentialSync: mocks.applyCredentialSync,
  ExtensionSyncError: class extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
      this.name = 'ExtensionSyncError'
    }
  },
}))

import { POST } from './route'
import { ExtensionSyncError } from '@seiton/db'

const EXTENSION_ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop'
const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }
const mockCtx = { params: Promise.resolve({}) }

const VALID_BODY = {
  source: 'notion',
  adapterVersion: 1,
  servicePresetName: 'Notion',
  candidates: [
    {
      externalId: 'ext-1',
      displayName: 'My Integration',
      keyTypeName: 'Internal Integration Secret',
      identifierHint: 'abcd',
      configUrl: 'https://www.notion.so/my-integrations/internal/ext-1',
    },
  ],
  approvedExternalIds: ['ext-1'],
}

function makeRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/extension/sync/apply', {
    method: 'POST',
    headers: {
      origin: EXTENSION_ORIGIN,
      'x-seiton-client': 'extension',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

describe('POST /api/extension/sync/apply', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('EXTENSION_ALLOWED_ORIGINS', EXTENSION_ORIGIN)
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.findFirstUsers.mockResolvedValue({ role: 'member' })
    mocks.applyCredentialSync.mockResolvedValue({ created: 1, updated: 0, unchanged: 0, disappeared: 0 })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('承認済み候補を書き込み結果を返す', async () => {
    const res = await POST(makeRequest(VALID_BODY), mockCtx)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      result: { created: 1, updated: 0, unchanged: 0, disappeared: 0 },
    })
    expect(mocks.applyCredentialSync).toHaveBeenCalledWith({
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
      servicePresetName: 'Notion',
      source: 'notion',
      adapterVersion: 1,
      candidates: VALID_BODY.candidates,
      approvedExternalIds: ['ext-1'],
    })
  })

  it('approvedExternalIds がないペイロードは 400 を返す', async () => {
    const withoutApproved: Partial<typeof VALID_BODY> = { ...VALID_BODY }
    delete withoutApproved.approvedExternalIds

    const res = await POST(makeRequest(withoutApproved), mockCtx)

    expect(res.status).toBe(400)
    expect(mocks.applyCredentialSync).not.toHaveBeenCalled()
  })

  it('DUPLICATE エラーを 409 にマップする', async () => {
    mocks.applyCredentialSync.mockRejectedValue(new ExtensionSyncError('dup', 'DUPLICATE'))

    const res = await POST(makeRequest(VALID_BODY), mockCtx)

    expect(res.status).toBe(409)
  })

  it('HINT_REJECTED エラーを 422 にマップする', async () => {
    mocks.applyCredentialSync.mockRejectedValue(new ExtensionSyncError('bad hint', 'HINT_REJECTED'))

    const res = await POST(makeRequest(VALID_BODY), mockCtx)

    expect(res.status).toBe(422)
  })

  it('ほかのユーザーの個人用ページの source は 403 で拒否する', async () => {
    const own = await POST(makeRequest({ ...VALID_BODY, source: 'notion-pat:user-1' }), mockCtx)
    expect(own.status).toBe(200)
    mocks.applyCredentialSync.mockClear()

    const res = await POST(makeRequest({ ...VALID_BODY, source: 'notion-pat:user-2' }), mockCtx)
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'SOURCE_USER_MISMATCH' })
    expect(mocks.applyCredentialSync).not.toHaveBeenCalled()
  })

  it('https 以外の configUrl は 400 を返す', async () => {
    const candidates = [{ ...VALID_BODY.candidates[0], configUrl: 'javascript:alert(1)' }]
    const res = await POST(makeRequest({ ...VALID_BODY, candidates }), mockCtx)

    expect(res.status).toBe(400)
    expect(mocks.applyCredentialSync).not.toHaveBeenCalled()
  })

  it('読み取れない行があったことを、サービス層に伝える', async () => {
    await POST(makeRequest({ ...VALID_BODY, partial: true, detailPage: true }), mockCtx)

    expect(mocks.applyCredentialSync).toHaveBeenCalledWith(expect.objectContaining({ partial: true, detailPage: true }))
  })
})
