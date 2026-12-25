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

  it.each([
    ['不正な JSON', '{"name": '],
    ['JSON でない文字列', 'name=x'],
    ['空のボディ', ''],
  ])('body が%sなら 400 Invalid JSON を返し、ハンドラは呼ばない', async (_label, raw) => {
    const handler = vi.fn()
    const req = new Request('http://localhost/api/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: raw,
    }) as unknown as NextRequest

    const res = await runRoute(req, { params: Promise.resolve({}) }, authCtx, { body: bodySchema }, handler)

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid JSON' })
    expect(handler).not.toHaveBeenCalled()
  })

  it('body が無いリクエストでも、body のスキーマを指定していなければ読まずに通す', async () => {
    const handler = vi.fn().mockResolvedValue(NextResponse.json({ ok: true }))
    const req = new Request('http://localhost/api/test', { method: 'POST' }) as unknown as NextRequest

    const res = await runRoute(req, { params: Promise.resolve({}) }, authCtx, {}, handler)

    expect(res.status).toBe(200)
  })

  it('JSON としては正しいがオブジェクトでない body は、スキーマの検証で 400 になる', async () => {
    const handler = vi.fn()

    const res = await runRoute(makeRequest(null), { params: Promise.resolve({}) }, authCtx, { body: bodySchema }, handler)

    expect(res.status).toBe(400)
    expect(await res.json()).not.toEqual({ error: 'Invalid JSON' })
    expect(handler).not.toHaveBeenCalled()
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
