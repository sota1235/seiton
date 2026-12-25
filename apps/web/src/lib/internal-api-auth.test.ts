import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { type NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import {
  withInternalAuth,
  MIN_INTERNAL_API_SECRET_LENGTH,
  INTERNAL_API_ORGANIZATION_ENV,
} from './internal-api-auth'

const originalEnv = process.env

/** MIN_INTERNAL_API_SECRET_LENGTH を満たすテスト用シークレット */
const VALID_SECRET = 'test-secret-with-sufficient-entropy-0123456789'

describe('withInternalAuth', () => {
  beforeEach(() => {
    process.env = { ...originalEnv, INTERNAL_API_SECRET: VALID_SECRET, SLACK_ORGANIZATION_ID: 'org-1' }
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

  it('正しい認証の場合 handler が呼ばれ、組織はサーバー側の設定から渡される', async () => {
    const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
    const handler = withInternalAuth(handlerFn)

    // リクエストは組織を一切指定していない
    const res = await handler(makeRequest({ authorization: `Bearer ${VALID_SECRET}` }), mockCtx)

    expect(res.status).toBe(200)
    expect(handlerFn).toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      { organizationId: 'org-1' },
    )
  })

  describe('操作対象の組織', () => {
    it('環境変数の名前は SLACK_ORGANIZATION_ID', () => {
      // .env.example・ドキュメント・デプロイ設定がこの名前を参照している
      expect(INTERNAL_API_ORGANIZATION_ENV).toBe('SLACK_ORGANIZATION_ID')
    })

    it('呼び出し側が x-organization-id で別の組織を指定しても、その組織では実行しない', async () => {
      const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
      const handler = withInternalAuth(handlerFn)

      const res = await handler(
        makeRequest({
          authorization: `Bearer ${VALID_SECRET}`,
          'x-organization-id': 'org-victim',
        }),
        mockCtx,
      )

      expect(res.status).toBe(403)
      expect(handlerFn).not.toHaveBeenCalled()
    })

    it.each([
      ['大文字小文字だけ違う値', 'ORG-1'],
      ['設定値を前方に含む値', 'org-1-other'],
      ['設定値の一部だけの値', 'org'],
      ['空の値', ''],
      ['ワイルドカードのつもりの値', '*'],
      ['複数の組織を並べた値', 'org-1, org-victim'],
    ])('x-organization-id が%sでも拒否する', async (_label, headerValue) => {
      const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
      const handler = withInternalAuth(handlerFn)

      const res = await handler(
        makeRequest({ authorization: `Bearer ${VALID_SECRET}`, 'x-organization-id': headerValue }),
        mockCtx,
      )

      expect(res.status).toBe(403)
      expect(handlerFn).not.toHaveBeenCalled()
    })

    it('x-organization-id が設定と同じ組織なら通す（旧バージョンの呼び出し元との互換）', async () => {
      const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
      const handler = withInternalAuth(handlerFn)

      const res = await handler(
        makeRequest({ authorization: `Bearer ${VALID_SECRET}`, 'x-organization-id': 'org-1' }),
        mockCtx,
      )

      expect(res.status).toBe(200)
      expect(handlerFn).toHaveBeenCalledWith(expect.anything(), expect.anything(), { organizationId: 'org-1' })
    })

    it('ハンドラに渡る組織は、リクエストのどの値にも左右されない', async () => {
      const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
      const handler = withInternalAuth(handlerFn)
      const req = new Request(
        'http://localhost/api/internal/test?organizationId=org-victim&organization_id=org-victim',
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${VALID_SECRET}`,
            'Content-Type': 'application/json',
            'x-org-id': 'org-victim',
            'x-seiton-organization-id': 'org-victim',
          },
          body: JSON.stringify({ organizationId: 'org-victim' }),
        },
      ) as unknown as NextRequest

      const res = await handler(req, mockCtx)

      expect(res.status).toBe(200)
      expect(handlerFn).toHaveBeenCalledWith(expect.anything(), expect.anything(), { organizationId: 'org-1' })
    })

    it('SLACK_ORGANIZATION_ID が未設定の場合は 500 を返し、ハンドラに進まない', async () => {
      delete process.env['SLACK_ORGANIZATION_ID']
      const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
      const handler = withInternalAuth(handlerFn)

      const res = await handler(makeRequest({ authorization: `Bearer ${VALID_SECRET}` }), mockCtx)

      expect(res.status).toBe(500)
      expect(handlerFn).not.toHaveBeenCalled()
    })

    it('未設定のとき、呼び出し側が指定した x-organization-id を代わりに使わない', async () => {
      delete process.env['SLACK_ORGANIZATION_ID']
      const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
      const handler = withInternalAuth(handlerFn)

      const res = await handler(
        makeRequest({ authorization: `Bearer ${VALID_SECRET}`, 'x-organization-id': 'org-victim' }),
        mockCtx,
      )

      expect(res.status).toBe(500)
      expect(handlerFn).not.toHaveBeenCalled()
    })

    it.each([
      ['空文字', ''],
      ['空白だけ', '   '],
      ['organizations.id の上限（36 文字）を超える値', 'o'.repeat(37)],
    ])('SLACK_ORGANIZATION_ID が%sの場合は 500 を返す', async (_label, value) => {
      process.env['SLACK_ORGANIZATION_ID'] = value
      const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
      const handler = withInternalAuth(handlerFn)

      const res = await handler(makeRequest({ authorization: `Bearer ${VALID_SECRET}` }), mockCtx)

      expect(res.status).toBe(500)
      expect(handlerFn).not.toHaveBeenCalled()
    })

    it('前後の空白は取り除いて使う', async () => {
      process.env['SLACK_ORGANIZATION_ID'] = '  org-1\n'
      const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
      const handler = withInternalAuth(handlerFn)

      const res = await handler(makeRequest({ authorization: `Bearer ${VALID_SECRET}` }), mockCtx)

      expect(res.status).toBe(200)
      expect(handlerFn).toHaveBeenCalledWith(expect.anything(), expect.anything(), { organizationId: 'org-1' })
    })

    it('組織が未設定でも、シークレットが違う呼び出しには設定状況を知らせない（401 のまま）', async () => {
      delete process.env['SLACK_ORGANIZATION_ID']
      const handler = withInternalAuth(async () => NextResponse.json({ ok: true }))

      const noToken = await handler(makeRequest(), mockCtx)
      const wrongToken = await handler(makeRequest({ authorization: 'Bearer wrong-token' }), mockCtx)

      expect(noToken.status).toBe(401)
      expect(wrongToken.status).toBe(401)
    })

    it('シークレットが違えば、正しい組織を指定していても 401 を返す', async () => {
      const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
      const handler = withInternalAuth(handlerFn)

      const res = await handler(
        makeRequest({ authorization: 'Bearer wrong-token', 'x-organization-id': 'org-1' }),
        mockCtx,
      )

      expect(res.status).toBe(401)
      expect(handlerFn).not.toHaveBeenCalled()
    })
  })

  describe('INTERNAL_API_SECRET の設定検証', () => {
    it('未設定の場合は 401 ではなく 500 を返す', async () => {
      delete process.env['INTERNAL_API_SECRET']
      const handlerFn = vi.fn(async () => NextResponse.json({ ok: true }))
      const handler = withInternalAuth(handlerFn)

      const res = await handler(
        makeRequest({ authorization: 'Bearer anything' }),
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
        makeRequest({ authorization: `Bearer ${'a'.repeat(MIN_INTERNAL_API_SECRET_LENGTH - 1)}` }),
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
        makeRequest({ authorization: `Bearer ${secret}` }),
        mockCtx,
      )

      expect(res.status).toBe(200)
    })
  })
})

describe('withInternalAuth（options 付き）', () => {
  beforeEach(() => {
    process.env = { ...originalEnv, INTERNAL_API_SECRET: VALID_SECRET, SLACK_ORGANIZATION_ID: 'org-1' }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  const authedHeaders = {
    authorization: `Bearer ${VALID_SECRET}`,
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
