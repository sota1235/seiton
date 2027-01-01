import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }))
vi.mock('@1password/sdk', () => ({ createClient }))

import { connectOnePassword } from './index'

const tokenFor = (payload: unknown) => `ops_${Buffer.from(JSON.stringify(payload)).toString('base64url')}`
const validToken = tokenFor({ signInAddress: 'my-team.1password.com' })

beforeEach(() => {
  createClient.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('connectOnePassword', () => {
  it.each(['my.1password.com', 'my.1password.eu', 'my.1password.ca', 'team.ent.1password.com'])(
    '%s のトークンで接続する',
    async (signInAddress) => {
      const client = {}
      createClient.mockResolvedValue(client)
      const token = tokenFor({ signInAddress })

      expect(await connectOnePassword(token)).toBe(client)
      expect(createClient).toHaveBeenCalledWith(expect.objectContaining({ auth: token }))
    },
  )

  it.each([
    '169.254.169.254',
    'http://127.0.0.1/x?',
    'evil.example.com',
    'evil.example.com/#.1password.com',
    'evil-1password.com',
    'my.1password.com.evil.example.com',
    'my.1password.com\n',
    undefined,
  ])('接続先が 1Password でないトークン（%j）は、通信せずに拒否する', async (signInAddress) => {
    await expect(connectOnePassword(tokenFor({ signInAddress }))).rejects.toMatchObject({ code: 'INVALID_TOKEN' })
    expect(createClient).not.toHaveBeenCalled()
  })

  it('中身を読めないトークンは、通信せずに拒否する', async () => {
    await expect(connectOnePassword(`ops_${'A'.repeat(40)}`)).rejects.toMatchObject({ code: 'INVALID_TOKEN' })
    expect(createClient).not.toHaveBeenCalled()
  })

  // 文言は @1password/sdk 0.5.0 が実際に返すもの
  it.each([
    ['authentication error: secret key from lookup response did not match local sk', 'INVALID_TOKEN'],
    ['authentication error: you are not authenticated', 'INVALID_TOKEN'],
    ["authentication error: you don't have the right permissions to access this resource", 'INVALID_TOKEN'],
    ['invalid service account token, please make sure you provide a valid service account token', 'INVALID_TOKEN'],
    ['authentication error: rate limit exceeded', 'RATE_LIMITED'],
    // トークンは有効かもしれないため、再発行を促さない
    ['authentication error: internal server error', 'UNAVAILABLE'],
    ['authentication error: request library compatibility issue: error sending request', 'UNAVAILABLE'],
  ])('「%s」を %s として扱い、元のエラーを残す', async (message, code) => {
    const cause = new Error(message)
    createClient.mockRejectedValue(cause)
    await expect(connectOnePassword(validToken)).rejects.toMatchObject({ code, cause })
  })

  it('応答がなければ打ち切る', async () => {
    vi.useFakeTimers()
    createClient.mockReturnValue(new Promise(() => {}))
    const result = expect(connectOnePassword(validToken)).rejects.toMatchObject({ code: 'UNAVAILABLE' })
    await vi.advanceTimersByTimeAsync(15_000)
    await result
  })
})
