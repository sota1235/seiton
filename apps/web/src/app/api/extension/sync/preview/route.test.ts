import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  previewCredentialSync: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: vi.fn().mockResolvedValue({ role: 'member' }) },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  previewCredentialSync: mocks.previewCredentialSync,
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
}

function makeRequest(body: unknown): NextRequest {
  return new Request('http://localhost/api/extension/sync/preview', {
    method: 'POST',
    headers: {
      origin: EXTENSION_ORIGIN,
      'x-seiton-client': 'extension',
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  }) as unknown as NextRequest
}

describe('POST /api/extension/sync/preview', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('EXTENSION_ALLOWED_ORIGINS', EXTENSION_ORIGIN)
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
    mocks.previewCredentialSync.mockResolvedValue({ items: [], disappeared: [] })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('差分計算結果を返す', async () => {
    const preview = {
      items: [{ externalId: 'ext-1', disposition: 'create', existingCredentialId: null, changedFields: [] }],
      disappeared: [],
    }
    mocks.previewCredentialSync.mockResolvedValue(preview)

    const res = await POST(makeRequest(VALID_BODY), mockCtx)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(preview)
    expect(mocks.previewCredentialSync).toHaveBeenCalledWith({
      organizationId: 'org-1',
      servicePresetName: 'Notion',
      source: 'notion',
      candidates: VALID_BODY.candidates,
    })
  })

  it('シークレット形状の identifierHint はスキーマ層で 400 を返す', async () => {
    const res = await POST(
      makeRequest({
        ...VALID_BODY,
        candidates: [{ ...VALID_BODY.candidates[0], identifierHint: 'secret_abcdefghijklmnopqrst' }],
      }),
      mockCtx,
    )

    expect(res.status).toBe(400)
    expect(mocks.previewCredentialSync).not.toHaveBeenCalled()
  })

  it('未知のキーを含むペイロードは strict スキーマで 400 を返す', async () => {
    const res = await POST(
      makeRequest({
        ...VALID_BODY,
        candidates: [{ ...VALID_BODY.candidates[0], rawSecret: 'secret_value' }],
      }),
      mockCtx,
    )

    expect(res.status).toBe(400)
  })

  it('サービス未有効化エラーを 409 にマップする', async () => {
    mocks.previewCredentialSync.mockRejectedValue(
      new ExtensionSyncError('not activated', 'SERVICE_NOT_ACTIVATED'),
    )

    const res = await POST(makeRequest(VALID_BODY), mockCtx)

    expect(res.status).toBe(409)
    expect(await res.json()).toMatchObject({ code: 'SERVICE_NOT_ACTIVATED' })
  })

  it('Origin ヘッダのないリクエストは 403 を返す', async () => {
    const req = new Request('http://localhost/api/extension/sync/preview', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-seiton-client': 'extension' },
      body: JSON.stringify(VALID_BODY),
    }) as unknown as NextRequest

    const res = await POST(req, mockCtx)

    expect(res.status).toBe(403)
  })

  it('ほかのユーザーの個人用ページの source は 403 で拒否する', async () => {
    const own = await POST(makeRequest({ ...VALID_BODY, source: 'notion-pat:user-1' }), mockCtx)
    expect(own.status).toBe(200)
    mocks.previewCredentialSync.mockClear()

    const res = await POST(makeRequest({ ...VALID_BODY, source: 'notion-pat:user-2' }), mockCtx)
    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'SOURCE_USER_MISMATCH' })
    expect(mocks.previewCredentialSync).not.toHaveBeenCalled()
  })

  it('https 以外の configUrl は 400 を返す', async () => {
    const candidates = [{ ...VALID_BODY.candidates[0], configUrl: 'javascript:alert(1)' }]
    const res = await POST(makeRequest({ ...VALID_BODY, candidates }), mockCtx)

    expect(res.status).toBe(400)
    expect(mocks.previewCredentialSync).not.toHaveBeenCalled()
  })

  it('読み取れない行があったことを、サービス層に伝える', async () => {
    await POST(makeRequest({ ...VALID_BODY, partial: true, detailPage: true }), mockCtx)

    expect(mocks.previewCredentialSync).toHaveBeenCalledWith(expect.objectContaining({ partial: true, detailPage: true }))
  })
})
