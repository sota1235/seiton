import { describe, expect, it } from 'vitest'
import { describeError } from './describe-error'

describe('describeError', () => {
  it('スタックトレースと code / status を出し、リクエストなどほかの値は出さない', () => {
    const err = Object.assign(new Error('Request failed'), {
      code: 'ERR_BAD_REQUEST',
      status: 401,
      config: { headers: { Authorization: 'Bearer dummy-token' } },
      request: { headers: { authorization: 'Bearer dummy-token' } },
    })
    const text = describeError(err)
    expect(text).toContain('Error: Request failed')
    expect(text).toContain('describe-error.test.ts')
    expect(text).toContain('code=ERR_BAD_REQUEST, status=401')
    expect(text).not.toContain('dummy-token')
  })

  it('不正な URL のエラーに含まれる入力値を出さない', () => {
    let caught: unknown
    try {
      new URL('postgres://user:dummy-password@host:bad/db')
    } catch (err) {
      caught = err
    }
    expect(caught).toBeDefined()
    expect(describeError(caught)).not.toContain('dummy-password')
  })

  it('原因のエラーもたどる', () => {
    const text = describeError(new Error('outer', { cause: Object.assign(new Error('inner'), { code: 'ECONNREFUSED' }) }))
    expect(text).toMatch(/Error: outer[\s\S]*Caused by: Error: inner[\s\S]*code=ECONNREFUSED/)
  })

  it('原因が循環していても終わる', () => {
    const err = new Error('loop')
    err.cause = err
    expect(describeError(err)).toContain('loop')
  })

  it('Error でない値でも、中身を出さずに説明を返す', () => {
    expect(describeError('text')).toBe('text')
    expect(describeError(undefined)).toBe('undefined')
    expect(describeError({ message: 'plain', token: 'dummy-token' })).toBe('plain')
    expect(describeError({ token: 'dummy-token' })).toBe('Unknown error (not an Error object)')
  })
})
