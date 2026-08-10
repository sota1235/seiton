import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest, NextResponse } from 'next/server'
import { withInternalAuth, MIN_INTERNAL_API_SECRET_LENGTH } from './internal-api-auth'

const originalEnv = process.env

/** MIN_INTERNAL_API_SECRET_LENGTH を満たすテスト用シークレット */
const VALID_SECRET = 'test-secret-with-sufficient-entropy-0123456789'

describe('withInternalAuth', () => {
  beforeEach(() => {
    process.env = { ...originalEnv, INTERNAL_API_SECRET: VALID_SECRET }
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    process.env = originalEnv
    vi.restoreAllMocks()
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

  it('トークンが正解の前方一致（プレフィックス）でも 401 を返す', async () => {
    const handler = withInternalAuth(async () => NextResponse.json({ ok: true }))

    const res = await handler(
      makeRequest({ authorization: `Bearer ${VALID_SECRET.slice(0, -1)}` }),
      mockCtx,
    )

    expect(res.status).toBe(401)
  })

  it('トークンが正解に余分な文字を足したものでも 401 を返す', async () => {
    const handler = withInternalAuth(async () => NextResponse.json({ ok: true }))

    const res = await handler(
      makeRequest({ authorization: `Bearer ${VALID_SECRET}x` }),
      mockCtx,
    )

    expect(res.status).toBe(401)
  })

  it('x-organization-id ヘッダーがない場合 400 を返す', async () => {
    const handler = withInternalAuth(async () => NextResponse.json({ ok: true }))

    const res = await handler(
      makeRequest({ authorization: `Bearer ${VALID_SECRET}` }),
      mockCtx,
    )

    expect(res.status).toBe(400)
  })

  it('正しい認証の場合 handler が呼ばれる', async () => {
    const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
    const handler = withInternalAuth(handlerFn)

    const res = await handler(
      makeRequest({
        authorization: `Bearer ${VALID_SECRET}`,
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

  describe('INTERNAL_API_SECRET の設定検証', () => {
    it('未設定の場合は 401 ではなく 500 を返す', async () => {
      delete process.env['INTERNAL_API_SECRET']
      const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
      const handler = withInternalAuth(handlerFn)

      const res = await handler(
        makeRequest({
          authorization: 'Bearer anything',
          'x-organization-id': 'org-1',
        }),
        mockCtx,
      )

      expect(res.status).toBe(500)
      expect(handlerFn).not.toHaveBeenCalled()
    })

    it(`${MIN_INTERNAL_API_SECRET_LENGTH} 文字未満の場合は 500 を返す`, async () => {
      process.env['INTERNAL_API_SECRET'] = 'a'.repeat(MIN_INTERNAL_API_SECRET_LENGTH - 1)
      const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
      const handler = withInternalAuth(handlerFn)

      const res = await handler(
        makeRequest({
          authorization: `Bearer ${'a'.repeat(MIN_INTERNAL_API_SECRET_LENGTH - 1)}`,
          'x-organization-id': 'org-1',
        }),
        mockCtx,
      )

      expect(res.status).toBe(500)
      expect(handlerFn).not.toHaveBeenCalled()
    })

    it(`ちょうど ${MIN_INTERNAL_API_SECRET_LENGTH} 文字なら通る`, async () => {
      const secret = 'b'.repeat(MIN_INTERNAL_API_SECRET_LENGTH)
      process.env['INTERNAL_API_SECRET'] = secret
      const handler = withInternalAuth(async () => NextResponse.json({ ok: true }))

      const res = await handler(
        makeRequest({
          authorization: `Bearer ${secret}`,
          'x-organization-id': 'org-1',
        }),
        mockCtx,
      )

      expect(res.status).toBe(200)
    })
  })
})
