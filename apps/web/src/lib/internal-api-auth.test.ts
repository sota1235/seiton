import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
const mocks = vi.hoisted(() => ({ resolveSlackMember: vi.fn() }))
vi.mock('./slack-members', () => ({ resolveSlackMember: mocks.resolveSlackMember }))

import { withInternalAuth, MIN_INTERNAL_API_SECRET_LENGTH } from './internal-api-auth'

const originalEnv = process.env

/** MIN_INTERNAL_API_SECRET_LENGTH を満たすテスト用シークレット */
const VALID_SECRET = 'test-secret-with-sufficient-entropy-0123456789'

describe('withInternalAuth', () => {
  beforeEach(() => {
    process.env = { ...originalEnv, INTERNAL_API_SECRET: VALID_SECRET }
    mocks.resolveSlackMember.mockReset().mockResolvedValue({ userId: 'user-1', organizationId: 'org-1' })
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

  it('x-slack-user-id ヘッダーがない場合 400 を返す', async () => {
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
        'x-slack-user-id': 'U12345',
      }),
      mockCtx,
    )

    expect(res.status).toBe(200)
    expect(handlerFn).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { userId: 'user-1', organizationId: 'org-1' },
    )
  })

  it('シークレットが違えば、Slack に問い合わせない', async () => {
    const handler = withInternalAuth(async () => NextResponse.json({ ok: true }))

    await handler(makeRequest({ authorization: 'Bearer wrong', 'x-slack-user-id': 'U12345' }), mockCtx)

    expect(mocks.resolveSlackMember).not.toHaveBeenCalled()
  })

  it.each([
    ['メンバーでなければ 403', () => mocks.resolveSlackMember.mockResolvedValue(null), 403, 'NOT_A_MEMBER'],
    ['Slack に確かめられなければ 503', () => mocks.resolveSlackMember.mockRejectedValue(new Error('timeout')), 503, 'SLACK_UNAVAILABLE'],
  ])('操作した人が%s を返し、ハンドラに進まない', async (_label, arrange, status, code) => {
    arrange()
    const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))

    const res = await withInternalAuth(handlerFn)(
      makeRequest({ authorization: `Bearer ${VALID_SECRET}`, 'x-slack-user-id': 'U12345' }),
      mockCtx,
    )

    expect(res.status).toBe(status)
    expect(await res.json()).toMatchObject({ code })
    expect(handlerFn).not.toHaveBeenCalled()
  })

  describe('INTERNAL_API_SECRET の設定検証', () => {
    it('未設定の場合は 401 ではなく 500 を返す', async () => {
      delete process.env['INTERNAL_API_SECRET']
      const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
      const handler = withInternalAuth(handlerFn)

      const res = await handler(
        makeRequest({
          authorization: 'Bearer anything',
          'x-slack-user-id': 'U12345',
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
          'x-slack-user-id': 'U12345',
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
          'x-slack-user-id': 'U12345',
        }),
        mockCtx,
      )

      expect(res.status).toBe(200)
    })
  })
})

describe('withInternalAuth（options 付き）', () => {
  beforeEach(() => {
    process.env = { ...originalEnv, INTERNAL_API_SECRET: VALID_SECRET }
    mocks.resolveSlackMember.mockReset().mockResolvedValue({ userId: 'user-1', organizationId: 'org-1' })
  })

  afterEach(() => {
    process.env = originalEnv
  })

  const authedHeaders = {
    authorization: `Bearer ${VALID_SECRET}`,
    'x-slack-user-id': 'U12345',
  }

  it('認証に失敗した場合はハンドラに進まない', async () => {
    const inner = vi.fn()
    const handler = withInternalAuth({ params: z.object({ id: z.string() }) }, inner)

    const res = await handler(
      new Request('http://localhost/api/internal/test') as unknown as NextRequest,
      { params: Promise.resolve({ id: 'x' }) },
    )

    expect(res.status).toBe(401)
    expect(inner).not.toHaveBeenCalled()
  })

  it('検証済みの params / body と organizationId をハンドラへ渡す', async () => {
    const inner = vi.fn().mockResolvedValue(NextResponse.json({ ok: true }))
    const handler = withInternalAuth(
      { params: z.object({ id: z.string() }), body: z.object({ name: z.string() }) },
      inner,
    )
    const req = new Request('http://localhost/api/internal/test', {
      method: 'POST',
      headers: { ...authedHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'x' }),
    }) as unknown as NextRequest

    const res = await handler(req, { params: Promise.resolve({ id: 'loc-1' }) })

    expect(res.status).toBe(200)
    expect(inner).toHaveBeenCalledWith({
      userId: 'user-1',
      organizationId: 'org-1',
      req,
      params: { id: 'loc-1' },
      body: { name: 'x' },
    })
  })

  it('params が不正なら 400 を返す', async () => {
    const inner = vi.fn()
    const handler = withInternalAuth({ params: z.object({ id: z.string().min(1) }) }, inner)

    const res = await handler(
      new Request('http://localhost/api/internal/test', { headers: authedHeaders }) as unknown as NextRequest,
      { params: Promise.resolve({ id: '' }) },
    )

    expect(res.status).toBe(400)
    expect(inner).not.toHaveBeenCalled()
  })
})
