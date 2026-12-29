import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API_TOKEN_LIMITS, limitApiToken } from './api-rate-limit'

let tokenId: string
let sequence = 0

function call(times: number, method = 'GET', id = tokenId) {
  return Array.from({ length: times }, () => limitApiToken(id, method)).filter((res) => res !== null)
}

describe('limitApiToken', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

  beforeEach(() => {
    vi.useFakeTimers()
    warn.mockClear()
    tokenId = `token-${++sequence}`
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('上限までは通し、超えたら待つ秒数を付けて 429 を返す', async () => {
    expect(call(API_TOKEN_LIMITS.all)).toHaveLength(0)

    const res = limitApiToken(tokenId, 'GET')
    expect(res?.status).toBe(429)
    expect(res?.headers.get('Retry-After')).toBe('1')
    expect(await res?.json()).toMatchObject({ code: 'RATE_LIMITED' })
  })

  it('書き込みは別の上限でも数え、使い切っても読み取りは通す', () => {
    expect(call(API_TOKEN_LIMITS.write, 'POST')).toHaveLength(0)
    expect(limitApiToken(tokenId, 'DELETE')?.status).toBe(429)
    expect(limitApiToken(tokenId, 'GET')).toBeNull()
    // 書き込みの 120 回と読み取りの 1 回も、全体の上限に含める
    expect(call(API_TOKEN_LIMITS.all - API_TOKEN_LIMITS.write - 1)).toHaveLength(0)
    expect(limitApiToken(tokenId, 'GET')?.status).toBe(429)
  })

  it('Retry-After の秒数だけ待てば通り、1 分で上限まで回復する', () => {
    call(API_TOKEN_LIMITS.write, 'POST')
    const retryAfter = Number(limitApiToken(tokenId, 'POST')?.headers.get('Retry-After'))
    vi.advanceTimersByTime(retryAfter * 1000)
    expect(limitApiToken(tokenId, 'POST')).toBeNull()

    vi.advanceTimersByTime(60_000)
    expect(call(API_TOKEN_LIMITS.write + 1, 'POST')).toHaveLength(1)
  })

  it('ほかのトークンには影響しない', () => {
    call(API_TOKEN_LIMITS.all + 1)
    expect(limitApiToken(`${tokenId}-other`, 'GET')).toBeNull()
  })

  it('ログは 1 分に 1 回だけ残す', () => {
    call(API_TOKEN_LIMITS.all + 50)
    expect(warn).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(60_000)
    call(API_TOKEN_LIMITS.all + 50)
    expect(warn).toHaveBeenCalledTimes(2)
  })
})
