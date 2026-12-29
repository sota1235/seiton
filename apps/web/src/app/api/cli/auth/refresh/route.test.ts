import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ refreshCliLogin: vi.fn(), revokeCliLogin: vi.fn() }))
vi.mock('@seiton/db', () => ({ ...mocks, ApiTokenServiceError: class extends Error {} }))

import { POST as revoke } from '../revoke/route'
import { POST as refresh } from './route'

const refreshToken = `seiton_rt_${'a'.repeat(86)}`
const attemptId = 'b'.repeat(43)
const request = (body: unknown) =>
  new Request('http://localhost', { method: 'POST', body: JSON.stringify(body) }) as unknown as NextRequest

beforeEach(() => vi.clearAllMocks())

describe('POST /api/cli/auth/refresh', () => {
  it('新しい組を返し、キャッシュさせない', async () => {
    const login = { token: { id: 't' }, accessToken: 'a', expiresIn: 3600, refreshToken: 'r' }
    mocks.refreshCliLogin.mockResolvedValue({ ok: true, login })
    const res = await refresh(request({ refreshToken, attemptId }))

    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual(login)
    expect(mocks.refreshCliLogin).toHaveBeenCalledWith(refreshToken, attemptId)
  })

  it('使えない値なら、理由の code を付けて 401', async () => {
    mocks.refreshCliLogin.mockResolvedValue({ ok: false, code: 'TOKEN_REUSED' })
    const res = await refresh(request({ refreshToken, attemptId }))
    expect(res.status).toBe(401)
    expect(await res.json()).toMatchObject({ code: 'TOKEN_REUSED' })
  })
})

it('試行 ID がなければ更新しない', async () => {
  expect((await refresh(request({ refreshToken }))).status).toBe(400)
  expect(mocks.refreshCliLogin).not.toHaveBeenCalled()
})

describe('POST /api/cli/auth/revoke', () => {
  it('ログインを失効する', async () => {
    expect((await revoke(request({ refreshToken }))).status).toBe(200)
    expect(mocks.revokeCliLogin).toHaveBeenCalledWith(refreshToken)
  })
})

it.each([null, {}, { refreshToken: `seiton_pat_${'a'.repeat(43)}` }, { refreshToken: `seiton_rt_${'a'.repeat(500)}` }])(
  '不正なボディはどちらも 400（%#）',
  async (body) => {
    expect((await refresh(request(body))).status).toBe(400)
    expect((await revoke(request(body))).status).toBe(400)
    expect(mocks.refreshCliLogin).not.toHaveBeenCalled()
    expect(mocks.revokeCliLogin).not.toHaveBeenCalled()
  },
)
