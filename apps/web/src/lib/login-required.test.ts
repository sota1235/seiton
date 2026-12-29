import { describe, expect, it } from 'vitest'
import { isLoginRequired } from './login-required'

const json = (status: number, body: unknown) => Response.json(body, { status })

describe('isLoginRequired', () => {
  it('入口が返す 401 は、ログインしていないことによる拒否', async () => {
    expect(await isLoginRequired(json(401, { error: '理由', code: 'LOGIN_REQUIRED' }))).toBe(true)
  })

  it('ほかの理由の 401 は当てはまらない', async () => {
    expect(await isLoginRequired(json(401, { error: 'API token has expired', code: 'TOKEN_EXPIRED' }))).toBe(false)
    expect(await isLoginRequired(json(401, { error: 'Unauthorized' }))).toBe(false)
  })

  it('401 でなければ、同じ code が付いていても当てはまらない', async () => {
    expect(await isLoginRequired(json(403, { error: '理由', code: 'LOGIN_REQUIRED' }))).toBe(false)
    expect(await isLoginRequired(json(200, { code: 'LOGIN_REQUIRED' }))).toBe(false)
  })

  it('本文が JSON でない 401 は当てはまらない', async () => {
    expect(await isLoginRequired(new Response('<html>', { status: 401 }))).toBe(false)
    expect(await isLoginRequired(new Response(null, { status: 401 }))).toBe(false)
  })

  it('確かめたあとも、呼び出し側は本文を読める', async () => {
    const res = json(401, { error: '理由', code: 'LOGIN_REQUIRED' })

    await isLoginRequired(res)

    expect(await res.json()).toEqual({ error: '理由', code: 'LOGIN_REQUIRED' })
  })
})
