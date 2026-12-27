import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest, NextResponse } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
}))

vi.mock('./auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: vi.fn().mockResolvedValue({ role: 'admin' }) },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
}))

import { DEFAULT_EXTENSION_ID } from '@seiton/shared'
import { withExtensionAuth } from './extension-auth'

const EXTENSION_ORIGIN = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop'
const AUTHED_SESSION = { user: { id: 'user-1', organizationId: 'org-1' } }
const mockCtx = { params: Promise.resolve({}) }

function makeRequest(options: {
  method?: string
  origin?: string | null
  clientHeader?: string | null
  contentType?: string | null
} = {}): NextRequest {
  const headers = new Headers()
  if (options.origin !== null) headers.set('origin', options.origin ?? EXTENSION_ORIGIN)
  if (options.clientHeader !== null) headers.set('x-seiton-client', options.clientHeader ?? 'extension')
  if (options.contentType !== undefined && options.contentType !== null) {
    headers.set('content-type', options.contentType)
  } else if (options.contentType !== null && (options.method ?? 'GET') !== 'GET') {
    headers.set('content-type', 'application/json')
  }
  return new Request('http://localhost/api/extension/session', {
    method: options.method ?? 'GET',
    headers,
  }) as unknown as NextRequest
}

const okHandler = vi.fn(async () => NextResponse.json({ ok: true }))

describe('withExtensionAuth', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('EXTENSION_ALLOWED_ORIGINS', EXTENSION_ORIGIN)
    mocks.auth.mockResolvedValue(AUTHED_SESSION)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('許可された Origin + カスタムヘッダ + セッションで handler を呼ぶ', async () => {
    const res = await withExtensionAuth(okHandler)(makeRequest(), mockCtx)

    expect(res.status).toBe(200)
    expect(okHandler).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ organizationId: 'org-1', userId: 'user-1', role: 'admin' }),
    )
  })

  it.each([undefined, ''])('EXTENSION_ALLOWED_ORIGINS が %j なら、配布している拡張だけを許可する', async (value) => {
    vi.stubEnv('EXTENSION_ALLOWED_ORIGINS', value)

    const distributed = await withExtensionAuth(okHandler)(
      makeRequest({ method: 'POST', origin: `chrome-extension://${DEFAULT_EXTENSION_ID}` }),
      mockCtx,
    )
    const other = await withExtensionAuth(okHandler)(makeRequest({ method: 'POST' }), mockCtx)

    expect(distributed.status).toBe(200)
    expect(other.status).toBe(403)
  })

  it('EXTENSION_ALLOWED_ORIGINS を設定すると、既定の拡張は許可しない', async () => {
    const res = await withExtensionAuth(okHandler)(
      makeRequest({ method: 'POST', origin: `chrome-extension://${DEFAULT_EXTENSION_ID}` }),
      mockCtx,
    )

    expect(res.status).toBe(403)
  })

  it('GET は Origin がなくても通す（Chrome は拡張からの GET に Origin を付けない）', async () => {
    const res = await withExtensionAuth(okHandler)(makeRequest({ origin: null }), mockCtx)

    expect(res.status).toBe(200)
  })

  it('Origin のない GET でも、カスタムヘッダがなければ 403 を返す', async () => {
    const res = await withExtensionAuth(okHandler)(
      makeRequest({ origin: null, clientHeader: null }),
      mockCtx,
    )

    expect(res.status).toBe(403)
    expect(okHandler).not.toHaveBeenCalled()
  })

  it('POST は Origin がなければ 403 を返す', async () => {
    const res = await withExtensionAuth(okHandler)(makeRequest({ method: 'POST', origin: null }), mockCtx)

    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'ORIGIN_NOT_ALLOWED', receivedOrigin: null })
    expect(okHandler).not.toHaveBeenCalled()
  })

  it('許可リストにない Origin は 403 を返し、受け取った Origin を code 付きで echo する', async () => {
    const res = await withExtensionAuth(okHandler)(
      makeRequest({ origin: 'https://evil.example.com' }),
      mockCtx,
    )

    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({
      error: 'Forbidden',
      code: 'ORIGIN_NOT_ALLOWED',
      receivedOrigin: 'https://evil.example.com',
    })
  })

  it('カスタムヘッダがない場合 403 を返す（CSRF 防御）', async () => {
    const res = await withExtensionAuth(okHandler)(makeRequest({ clientHeader: null }), mockCtx)

    expect(res.status).toBe(403)
    expect(await res.json()).toMatchObject({ code: 'CLIENT_HEADER_MISSING' })
    expect(mocks.auth).not.toHaveBeenCalled()
  })

  it('POST で Content-Type が JSON でない場合 415 を返す', async () => {
    const res = await withExtensionAuth(okHandler)(
      makeRequest({ method: 'POST', contentType: 'text/plain' }),
      mockCtx,
    )

    expect(res.status).toBe(415)
  })

  it('セッションがない場合 401 の JSON を返す（/login への 307 にしない）', async () => {
    mocks.auth.mockResolvedValue(null)

    const res = await withExtensionAuth(okHandler)(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
    expect(okHandler).not.toHaveBeenCalled()
  })

  it('カンマ区切りの複数 Origin を許可できる', async () => {
    vi.stubEnv(
      'EXTENSION_ALLOWED_ORIGINS',
      `chrome-extension://otherextensionidotherextensionid, ${EXTENSION_ORIGIN}`,
    )

    const res = await withExtensionAuth(okHandler)(makeRequest(), mockCtx)

    expect(res.status).toBe(200)
  })
})
