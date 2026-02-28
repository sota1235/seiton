import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest, NextResponse } from 'next/server'
import { withInternalAuth } from './internal-api-auth'

const originalEnv = process.env

describe('withInternalAuth', () => {
  beforeEach(() => {
    process.env = { ...originalEnv, INTERNAL_API_SECRET: 'test-secret' }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  function makeRequest(headers: Record<string, string> = {}): NextRequest {
    return new Request('http://localhost/api/internal/test', {
      headers,
    }) as unknown as NextRequest
  }

  const mockCtx = { params: Promise.resolve({}) }

  it('Authorization ヘッダーがない場合 401 を返す', async () => {
    const handler = withInternalAuth(async () => NextResponse.json({ ok: true }))

    const res = await handler(makeRequest(), mockCtx)

    expect(res.status).toBe(401)
  })

  it('Bearer トークンが不正な場合 401 を返す', async () => {
    const handler = withInternalAuth(async () => NextResponse.json({ ok: true }))

    const res = await handler(
      makeRequest({ authorization: 'Bearer wrong-token' }),
      mockCtx,
    )

    expect(res.status).toBe(401)
  })

  it('x-organization-id ヘッダーがない場合 400 を返す', async () => {
    const handler = withInternalAuth(async () => NextResponse.json({ ok: true }))

    const res = await handler(
      makeRequest({ authorization: 'Bearer test-secret' }),
      mockCtx,
    )

    expect(res.status).toBe(400)
  })

  it('正しい認証の場合 handler が呼ばれる', async () => {
    const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
    const handler = withInternalAuth(handlerFn)

    const res = await handler(
      makeRequest({
        authorization: 'Bearer test-secret',
        'x-organization-id': 'org-1',
      }),
      mockCtx,
    )

    expect(res.status).toBe(200)
    expect(handlerFn).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { organizationId: 'org-1' },
    )
  })
})
