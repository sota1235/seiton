import { describe, it, expect, vi } from 'vitest'
import { type NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { runRoute } from './api-route'

function makeRequest(body?: unknown): NextRequest {
  const init: RequestInit = { method: 'POST' }
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' }
    init.body = JSON.stringify(body)
  }
  return new Request('http://localhost/api/test', init) as unknown as NextRequest
}

const authCtx = { organizationId: 'org-1', userId: 'user-1' }
const paramsSchema = z.object({ id: z.string().min(1) })
const bodySchema = z.object({ name: z.string().min(1) })

describe('runRoute', () => {
  it('params / body を検証し、認証コンテキストと併せてハンドラへ渡す', async () => {
    const handler = vi.fn().mockResolvedValue(NextResponse.json({ ok: true }))
    const req = makeRequest({ name: 'x' })

    const res = await runRoute(
      req,
      { params: Promise.resolve({ id: 'abc' }) },
      authCtx,
      { params: paramsSchema, body: bodySchema },
      handler,
    )

    expect(res.status).toBe(200)
    expect(handler).toHaveBeenCalledWith({
      ...authCtx,
      req,
      params: { id: 'abc' },
      body: { name: 'x' },
    })
  })

  it('スキーマ未指定の params / body は undefined になる', async () => {
    const handler = vi.fn().mockResolvedValue(NextResponse.json({ ok: true }))

    await runRoute(makeRequest(), { params: Promise.resolve({}) }, authCtx, {}, handler)

    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ params: undefined, body: undefined }))
  })

  it('params が不正なら 400 Bad Request を返し、body は読まない', async () => {
    const handler = vi.fn()
    const req = makeRequest({ name: 'x' })
    const json = vi.spyOn(req, 'json')

    const res = await runRoute(
      req,
      { params: Promise.resolve({ id: '' }) },
      authCtx,
      { params: paramsSchema, body: bodySchema },
      handler,
    )

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Bad Request' })
    expect(json).not.toHaveBeenCalled()
    expect(handler).not.toHaveBeenCalled()
  })

  it('body が不正なら 400 と Zod の flatten() を返す', async () => {
    const handler = vi.fn()

    const res = await runRoute(
      makeRequest({ name: '' }),
      { params: Promise.resolve({}) },
      authCtx,
      { body: bodySchema },
      handler,
    )

    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error.fieldErrors.name).toBeDefined()
    expect(handler).not.toHaveBeenCalled()
  })

  it.each(['{"name":', ''])('body が JSON でなければ（%j）、400 INVALID_JSON を返す', async (text) => {
    const handler = vi.fn()
    const req = new Request('http://localhost/api/test', { method: 'POST', body: text }) as unknown as NextRequest

    const res = await runRoute(req, { params: Promise.resolve({}) }, authCtx, { body: bodySchema }, handler)

    expect(res.status).toBe(400)
    expect((await res.json()).code).toBe('INVALID_JSON')
    expect(handler).not.toHaveBeenCalled()
  })

  it('body を読む途中の通信の失敗は、入力の誤りとして扱わない', async () => {
    const err = new TypeError('terminated')
    const req = makeRequest({ name: 'x' })
    vi.spyOn(req, 'json').mockRejectedValue(err)

    await expect(
      runRoute(req, { params: Promise.resolve({}) }, authCtx, { body: bodySchema }, vi.fn()),
    ).rejects.toBe(err)
  })

  describe('キーの値の検査', () => {
    // 本物の値と間違われないよう、実行時に組み立てる
    const secret = `ghp_${'aB3dE6gH9k'.repeat(4)}`
    const schema = z.object({ note: z.string(), nested: z.record(z.string(), z.unknown()).optional() })
    const ctx = { params: Promise.resolve({}) }

    it.each([
      { note: `メモ\n値は ${secret}` },
      { note: '', nested: { list: [{ text: secret }] } },
      { note: '', nested: { [secret]: true } },
    ])('どの深さにあっても 400 で拒否し、値を返さない', async (input) => {
      const handler = vi.fn()

      const res = await runRoute(makeRequest(input), ctx, authCtx, { body: schema }, handler)

      expect(res.status).toBe(400)
      const text = await res.text()
      expect(JSON.parse(text).code).toBe('SECRET_DETECTED')
      expect(text).not.toContain(secret)
      expect(handler).not.toHaveBeenCalled()
    })

    it('secretFields に挙げた項目だけは受け取る', async () => {
      const handler = vi.fn().mockResolvedValue(NextResponse.json({ ok: true }))
      const options = { body: schema, secretFields: ['nested'] }

      const allowed = await runRoute(makeRequest({ note: '', nested: { token: secret } }), ctx, authCtx, options, handler)
      const rejected = await runRoute(makeRequest({ note: secret }), ctx, authCtx, options, handler)

      expect(allowed.status).toBe(200)
      expect(rejected.status).toBe(400)
      expect(handler).toHaveBeenCalledTimes(1)
    })
  })

  it('mapError がレスポンスを返した例外はそのレスポンスになる', async () => {
    const handler = vi.fn().mockRejectedValue(new Error('conflict'))
    const mapError = vi.fn((err: unknown) =>
      err instanceof Error && err.message === 'conflict'
        ? NextResponse.json({ error: 'conflict' }, { status: 409 })
        : null,
    )

    const res = await runRoute(makeRequest(), { params: Promise.resolve({}) }, authCtx, { mapError }, handler)

    expect(res.status).toBe(409)
  })

  it('mapError が null を返した例外は rethrow する', async () => {
    const err = new Error('unexpected')
    const handler = vi.fn().mockRejectedValue(err)

    await expect(
      runRoute(makeRequest(), { params: Promise.resolve({}) }, authCtx, { mapError: () => null }, handler),
    ).rejects.toBe(err)
  })

  it('mapError 未指定なら例外はそのまま伝播する', async () => {
    const err = new Error('unexpected')
    const handler = vi.fn().mockRejectedValue(err)

    await expect(
      runRoute(makeRequest(), { params: Promise.resolve({}) }, authCtx, {}, handler),
    ).rejects.toBe(err)
  })
})
