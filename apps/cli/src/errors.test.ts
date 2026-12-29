import { describe, expect, it, vi } from 'vitest'
import { createTestCli, jsonResponse, loggedInEnv } from './test-helpers'

const rateLimited = (retryAfter: string) =>
  new Response(JSON.stringify({ error: 'Too many requests', code: 'RATE_LIMITED' }), {
    status: 429,
    headers: { 'Retry-After': retryAfter },
  })

async function errorOf(response: Response | Error, ...argv: string[]) {
  const cli = createTestCli(loggedInEnv)
  if (response instanceof Error) cli.fetchMock.mockRejectedValue(response)
  else cli.fetchMock.mockResolvedValue(response)
  const { exitCode, stdout, stderr } = await cli.run(...(argv.length > 0 ? argv : ['whoami']))
  expect(stdout).toBe('')
  return { exitCode, ...(JSON.parse(stderr) as { error: Record<string, unknown> }).error }
}

describe('エラーと exit code', () => {
  it.each([
    [400, { error: 'Bad Request' }, 'VALIDATION', 7],
    [401, { error: 'Unauthorized' }, 'UNAUTHORIZED', 3],
    [401, { error: 'Unauthorized', code: 'TOKEN_EXPIRED' }, 'TOKEN_EXPIRED', 3],
    [403, { error: 'Forbidden' }, 'FORBIDDEN', 4],
    [403, { error: 'Forbidden', code: 'TOKEN_SCOPE' }, 'TOKEN_SCOPE', 4],
    [404, { error: 'Not Found' }, 'NOT_FOUND', 5],
    [409, { error: 'locked' }, 'CONFLICT', 6],
    [500, { error: 'boom' }, 'SERVER', 1],
  ])('HTTP %i %j', async (status, body, code, exitCode) => {
    expect(await errorOf(jsonResponse(body, status))).toMatchObject({ status, code, exitCode })
  })

  it('入力エラーは項目ごとの内容を details に入れる', async () => {
    const details = { fieldErrors: { page: ['Expected number'] }, formErrors: [] }
    expect(await errorOf(jsonResponse({ error: details }, 400))).toMatchObject({ code: 'VALIDATION', details })
  })

  it('JSON でない 5xx はサーバーのエラーとして扱う', async () => {
    expect(await errorOf(new Response('<html>', { status: 502 }))).toMatchObject({ code: 'SERVER', exitCode: 1 })
  })

  it('接続できない・seiton 以外が応答したときは NETWORK', async () => {
    const refused = new TypeError('fetch failed', { cause: new Error('ECONNREFUSED') })
    expect(await errorOf(refused)).toMatchObject({ code: 'NETWORK', exitCode: 8 })
    expect(await errorOf(new Response('<html>', { status: 200 }))).toMatchObject({ code: 'NETWORK' })
    expect(await errorOf(new Response('<html>', { status: 404 }))).toMatchObject({ code: 'NETWORK' })
    expect(
      await errorOf(new Response(null, { status: 307, headers: { location: '/login' } })),
    ).toMatchObject({ code: 'NETWORK' })
  })

  it('回数の上限に達したら、指示された秒数だけ待って同じ内容でやり直す', async () => {
    const cli = createTestCli(loggedInEnv)
    cli.fetchMock
      .mockResolvedValueOnce(rateLimited('2'))
      .mockResolvedValueOnce(rateLimited('1'))
      .mockResolvedValueOnce(jsonResponse({ note: { id: 'n-1' } }, 201))
    const { exitCode } = await cli.run('note', 'create', '--title', 't')

    expect(exitCode).toBe(0)
    expect(vi.mocked(cli.deps.sleep).mock.calls).toEqual([[2000], [1000]])
    const bodies = cli.fetchMock.mock.calls.map(([, init]) => (init as RequestInit).body)
    expect(bodies).toHaveLength(3)
    expect(new Set(bodies).size).toBe(1)
  })

  it('合計 60 秒待っても通らなければ RATE_LIMITED で終わる', async () => {
    const cli = createTestCli(loggedInEnv)
    // 待つ秒数のない 429 は、前段のプロキシなどが返す
    cli.fetchMock.mockImplementation(async () => new Response('Rate exceeded.', { status: 429 }))
    const { exitCode, stderr } = await cli.run('whoami')

    expect(exitCode).toBe(1)
    expect(JSON.parse(stderr).error).toMatchObject({ code: 'RATE_LIMITED', status: 429 })
    expect(vi.mocked(cli.deps.sleep).mock.calls).toEqual(Array.from({ length: 12 }, () => [5000]))
  })

  it('IAP に止められたときは PROXY_AUTH', async () => {
    const generated = new Response('denied', { status: 401, headers: { 'x-goog-iap-generated-response': 'true' } })
    const redirect = new Response(null, {
      status: 302,
      headers: { location: 'https://accounts.google.com/o/oauth2/v2/auth?x=1' },
    })
    expect(await errorOf(generated)).toMatchObject({ code: 'PROXY_AUTH', exitCode: 8 })
    expect(await errorOf(redirect)).toMatchObject({ code: 'PROXY_AUTH', exitCode: 8 })
  })

  it('使い方の誤りは exit 2 で、通信しない', async () => {
    const cli = createTestCli(loggedInEnv)
    for (const argv of [['credential'], ['nope'], ['credential', 'list', '--status', 'x'], ['whoami', '--nope']]) {
      const { exitCode, stderr } = await cli.run(...argv)
      expect(exitCode).toBe(2)
      expect(JSON.parse(stderr).error.code).toBe('USAGE')
    }
    expect(cli.fetchMock).not.toHaveBeenCalled()
  })
})
