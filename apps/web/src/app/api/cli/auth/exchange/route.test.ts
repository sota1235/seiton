import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const exchangeCliAuthCode = vi.hoisted(() => vi.fn())
vi.mock('@seiton/db', () => ({
  exchangeCliAuthCode,
  CliAuthCodeError: class CliAuthCodeError extends Error {},
  ApiTokenServiceError: class ApiTokenServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
    }
  },
}))

import { ApiTokenServiceError, CliAuthCodeError } from '@seiton/db'
import { POST } from './route'

const body = { code: 'a'.repeat(43), codeVerifier: 'v'.repeat(43) }
const post = (raw: string) =>
  POST(new Request('http://localhost/api/cli/auth/exchange', { method: 'POST', body: raw }) as unknown as NextRequest)

describe('POST /api/cli/auth/exchange', () => {
  beforeEach(() => vi.clearAllMocks())

  it('トークンの値を返し、キャッシュさせない', async () => {
    const login = { token: { id: 't' }, accessToken: 'seiton_at_x', expiresIn: 3600, refreshToken: 'seiton_rt_x' }
    exchangeCliAuthCode.mockResolvedValue(login)
    const res = await post(JSON.stringify(body))

    expect(res.status).toBe(201)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual(login)
    expect(exchangeCliAuthCode).toHaveBeenCalledWith(body)
  })

  it('コードが無効なら 400 INVALID_CODE', async () => {
    exchangeCliAuthCode.mockRejectedValue(new CliAuthCodeError())
    const res = await post(JSON.stringify(body))

    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({ code: 'INVALID_CODE' })
  })

  it('トークンの上限に達していたら 409', async () => {
    exchangeCliAuthCode.mockRejectedValue(new ApiTokenServiceError('上限', 'LIMIT_EXCEEDED'))
    expect((await post(JSON.stringify(body))).status).toBe(409)
  })

  it.each(['', '{', '{}', JSON.stringify({ ...body, codeVerifier: 'short' })])(
    '不正なボディは 400（%s）',
    async (raw) => {
      expect((await post(raw)).status).toBe(400)
      expect(exchangeCliAuthCode).not.toHaveBeenCalled()
    },
  )
})
