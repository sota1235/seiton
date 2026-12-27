import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { hostname } from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { withTokenLock } from './login-token'
import {
  accessToken,
  approveInBrowser,
  BASE_URL,
  createTestCli,
  issuedLogin,
  jsonResponse,
  ME,
  refreshToken,
  TOKEN,
} from './test-helpers'

type TestCli = ReturnType<typeof createTestCli>

/** ログイン・更新のたびに違うトークンを発行し、今のアクセストークンだけを受け付けるサーバー */
function createLoginCli() {
  const cli = createTestCli()
  approveInBrowser(cli)
  const server = {
    issued: 0,
    refresh: (): Response | Promise<Response> => jsonResponse(issuedLogin(++server.issued)),
    revoke: () => jsonResponse({ success: true }),
  }
  cli.fetchMock.mockImplementation(async (input, init) => {
    switch (new URL(String(input)).pathname) {
      case '/api/cli/auth/exchange':
        return jsonResponse(issuedLogin(++server.issued), 201)
      case '/api/cli/auth/refresh':
        return server.refresh()
      case '/api/cli/auth/revoke':
        return server.revoke()
      default: {
        const authorization = new Headers(init?.headers).get('authorization')
        const isCurrent = authorization === `Bearer ${accessToken(server.issued)}` || authorization === `Bearer ${TOKEN}`
        return isCurrent ? jsonResponse(ME) : jsonResponse({ code: 'TOKEN_INVALID' }, 401)
      }
    }
  })
  const requests = () => cli.fetchMock.mock.calls.map((_, i) => cli.request(i))
  const bodies = (pathname: string) =>
    requests()
      .filter(({ url }) => url.endsWith(pathname))
      .map(({ url, body }) => [new URL(url).origin, (body as { refreshToken: string }).refreshToken])
  return {
    cli,
    server,
    login: (...options: string[]) => cli.run('auth', 'login', '--base-url', BASE_URL, ...options),
    refreshes: () => bodies('/api/cli/auth/refresh'),
    attempts: () =>
      requests()
        .filter(({ url }) => url.endsWith('/api/cli/auth/refresh'))
        .map(({ body }) => (body as { attemptId: string }).attemptId),
    revocations: () => bodies('/api/cli/auth/revoke'),
    apiTokens: () =>
      requests()
        .filter(({ url }) => url.endsWith('/api/me'))
        .map(({ headers }) => headers.get('authorization')?.replace('Bearer ', '')),
  }
}

const saved = (cli: TestCli) =>
  JSON.parse(cli.keyring.values.get('default')!) as { accessToken: string; accessExpiresAt: number }

function expireAccessToken(cli: TestCli) {
  cli.keyring.values.set('default', JSON.stringify({ ...saved(cli), accessExpiresAt: Date.now() - 1 }))
}

describe('アクセストークンの更新', () => {
  it('期限内なら更新しない', async () => {
    const { cli, login, refreshes } = createLoginCli()
    await login()
    expect((await cli.run('whoami')).exitCode).toBe(0)
    expect(refreshes()).toEqual([])
  })

  it('期限が切れていたら、更新して保存してから呼び出す', async () => {
    const { cli, login, refreshes, apiTokens } = createLoginCli()
    await login()
    expireAccessToken(cli)
    cli.fetchMock.mockClear()

    expect((await cli.run('whoami')).exitCode).toBe(0)

    expect(refreshes()).toEqual([[BASE_URL, refreshToken(1)]])
    expect(apiTokens()).toEqual([accessToken(2)])
    expect(saved(cli)).toMatchObject({ accessToken: accessToken(2), refreshToken: refreshToken(2) })
    expect(saved(cli).accessExpiresAt).toBeGreaterThan(Date.now() + 3_500_000)
  })

  it('期限内に見えてもサーバーに拒否されたら、更新してやり直す', async () => {
    const { cli, server, login, refreshes, apiTokens } = createLoginCli()
    await login()
    cli.fetchMock.mockClear()
    server.issued = 5

    expect((await cli.run('whoami')).exitCode).toBe(0)

    expect(refreshes()).toEqual([[BASE_URL, refreshToken(1)]])
    expect(apiTokens()).toEqual([accessToken(1), accessToken(6)])
  })

  it('同時に実行しても、同じリフレッシュトークンを 2 回使わない', async () => {
    const { cli, login, refreshes } = createLoginCli()
    await login()
    expireAccessToken(cli)

    const results = await Promise.all(Array.from({ length: 5 }, () => cli.run('whoami')))

    expect(results.map(({ exitCode }) => exitCode)).toEqual([0, 0, 0, 0, 0])
    expect(refreshes()).toEqual([[BASE_URL, refreshToken(1)]])
  })

  it.each([
    ['レスポンスが届かない', () => Promise.reject(new TypeError('fetch failed'))],
    ['途中の 502', () => new Response('Bad Gateway', { status: 502 })],
  ])('%sときは、同じ値ですぐにやり直す', async (_name, failure) => {
    const { cli, server, login, refreshes, attempts } = createLoginCli()
    await login()
    expireAccessToken(cli)
    const { refresh } = server
    server.refresh = () => {
      server.refresh = refresh
      return failure()
    }

    expect((await cli.run('whoami')).exitCode).toBe(0)
    expect(refreshes()).toEqual([
      [BASE_URL, refreshToken(1)],
      [BASE_URL, refreshToken(1)],
    ])
    expect(new Set(attempts()).size).toBe(1)
  })

  it('結果が分からないまま終わったら、次の実行でも同じ試行としてやり直し、成功したら新しくする', async () => {
    const { cli, server, login, attempts } = createLoginCli()
    await login()
    expireAccessToken(cli)
    const { refresh } = server
    server.refresh = () => Promise.reject(new TypeError('fetch failed'))
    expect((await cli.run('whoami')).exitCode).toBe(8)
    server.refresh = refresh

    expect((await cli.run('whoami')).exitCode).toBe(0)
    expect(attempts()).toHaveLength(3)
    expect(new Set(attempts()).size).toBe(1)

    expireAccessToken(cli)
    expect((await cli.run('whoami')).exitCode).toBe(0)
    expect(new Set(attempts()).size).toBe(2)
    expect(attempts()[0]).toMatch(/^[\w-]{43}$/)
  })

  it('先にほかのプロセスが更新して保存していたら、それを使う', async () => {
    const { cli, server, login } = createLoginCli()
    await login()
    const latest = { ...saved(cli), accessToken: accessToken(2), refreshToken: refreshToken(2) }
    expireAccessToken(cli)
    server.refresh = () => {
      server.issued = 2
      cli.keyring.values.set('default', JSON.stringify(latest))
      return jsonResponse({ code: 'TOKEN_INVALID' }, 401)
    }
    expect((await cli.run('whoami')).exitCode).toBe(0)
  })

  it.each([
    ['TOKEN_EXPIRED', 'seiton auth login'],
    ['TOKEN_REVOKED', 'seiton auth login'],
    ['TOKEN_REUSED', 'stolen'],
  ])('更新を拒否されたら、値を出さずに理由を伝える（%s）', async (code, message) => {
    const { cli, server, login } = createLoginCli()
    await login()
    expireAccessToken(cli)
    server.refresh = () => jsonResponse({ code }, 401)

    const { exitCode, stderr } = await cli.run('whoami')

    expect(exitCode).toBe(3)
    expect(stderr).toContain(code)
    expect(stderr).toContain(message)
    expect(stderr).not.toMatch(/seiton_[ar]t_/)
  })

  it('更新したトークンを保存できなくても、実行中のコマンドは終える', async () => {
    const { cli, login } = createLoginCli()
    await login()
    expireAccessToken(cli)
    const { set } = cli.deps.stores.keyring
    cli.deps.stores.keyring.set = async (profile, value) => {
      if (!value.includes('refreshAttemptId')) throw new Error('locked')
      await set(profile, value)
    }
    const { exitCode, stderr } = await cli.run('whoami')
    expect(exitCode).toBe(0)
    expect(stderr).toContain('Could not save the refreshed login')
  })

  it('保管先に書けないと分かったら、リフレッシュトークンを使わない', async () => {
    const { cli, login, refreshes } = createLoginCli()
    await login()
    expireAccessToken(cli)
    cli.deps.stores.keyring.set = async () => {
      throw new Error('locked')
    }
    const { exitCode, stderr } = await cli.run('whoami')
    expect(exitCode).toBe(8)
    expect(stderr).toContain('Cannot save the refreshed login: locked')
    expect(refreshes()).toEqual([])
  })

  it('保存している間にロックを奪われたら、リフレッシュトークンを使わない', async () => {
    const { cli, login, refreshes } = createLoginCli()
    await login()
    expireAccessToken(cli)
    cli.deps.stores.keyring.set = async () => writeFileSync(path.join(cli.configDir, 'token.lock'), 'other')
    expect((await cli.run('whoami')).exitCode).toBe(8)
    expect(refreshes()).toEqual([])
  })

  it('設定ファイルの接続先と発行元が違えば、送らない', async () => {
    const { cli, login } = createLoginCli()
    await login()
    cli.keyring.values.set('default', JSON.stringify({ ...saved(cli), baseUrl: 'https://other.example.com' }))
    cli.fetchMock.mockClear()
    expect((await cli.run('whoami')).exitCode).toBe(3)
    expect(cli.fetchMock).not.toHaveBeenCalled()
  })

  it('保存した値が壊れていたら、中身を出さずに伝える', async () => {
    const { cli, login } = createLoginCli()
    await login()
    cli.keyring.values.set('default', `{"refreshToken":"${refreshToken(1)}"}`)
    const { exitCode, stderr } = await cli.run('whoami')
    expect(exitCode).toBe(8)
    expect(stderr).not.toContain(refreshToken(1))
  })
})

describe('使わなくなったログインの失効', () => {
  it('ログアウトすると、手元から消してサーバー側でも失効する', async () => {
    const { cli, revocations, login } = createLoginCli()
    await login()
    expireAccessToken(cli)

    const { exitCode, stdout } = await cli.run('auth', 'logout')

    expect(exitCode).toBe(0)
    expect(JSON.parse(stdout)).toEqual({ loggedOut: true, revoked: true })
    expect(revocations()).toEqual([[BASE_URL, refreshToken(1)]])
    expect(cli.keyring.values.size).toBe(0)
  })

  it('ログインし直すと、新しいものを保存してから古いものだけを失効する', async () => {
    const { cli, revocations, login } = createLoginCli()
    await login()
    expect(revocations()).toEqual([])

    expect((await login()).exitCode).toBe(0)

    expect(revocations()).toEqual([[BASE_URL, refreshToken(1)]])
    expect(saved(cli).accessToken).toBe(accessToken(2))
  })

  it('別のサーバーにログインし直すと、古いものは元のサーバーにだけ送る', async () => {
    const { revocations, login } = createLoginCli()
    await login()
    await login('--base-url', 'https://other.example.com')
    expect(revocations()).toEqual([[BASE_URL, refreshToken(1)]])
  })

  it('新しいものを保存できなければ、それを失効して古いものを残す', async () => {
    const { cli, revocations, login } = createLoginCli()
    await login()
    cli.deps.stores.keyring.set = cli.deps.stores.file.set = async () => {
      throw new Error('disk full')
    }
    expect((await login()).exitCode).not.toBe(0)
    expect(revocations()).toEqual([[BASE_URL, refreshToken(2)]])
  })

  it('--profile の違うログインは失効しない', async () => {
    const { revocations, login } = createLoginCli()
    await login()
    await login('--profile', 'staging')
    expect(revocations()).toEqual([])
  })

  it('--with-token で API トークンに替えたら失効する', async () => {
    const { cli, revocations, login } = createLoginCli()
    await login()
    cli.deps.readStdin = async () => TOKEN
    expect((await login('--with-token')).exitCode).toBe(0)
    expect(revocations()).toEqual([[BASE_URL, refreshToken(1)]])
  })

  it('失効できなくても、ログアウトは終えて、手動での失効を案内する', async () => {
    const { cli, server, login } = createLoginCli()
    await login()
    server.revoke = () => jsonResponse({ error: 'Internal' }, 500)

    const { exitCode, stdout, stderr } = await cli.run('auth', 'logout')

    expect(exitCode).toBe(0)
    expect(JSON.parse(stdout)).toEqual({ loggedOut: true, revoked: false })
    expect(stderr).toContain(`${BASE_URL}/settings/api-tokens`)
    expect(stderr).not.toContain(refreshToken(1))
    expect(cli.keyring.values.size).toBe(0)
  })
})

it('短命なアクセストークンは --with-token で保存できない', async () => {
  const { cli, login } = createLoginCli()
  cli.deps.readStdin = async () => accessToken(1)
  expect((await login('--with-token')).exitCode).toBe(2)
  expect(cli.fetchMock).not.toHaveBeenCalled()
})

describe('withTokenLock', () => {
  const lockFile = (cli: TestCli) => path.join(cli.configDir, 'token.lock')

  it('1 つずつ実行し、失敗しても次に進める', async () => {
    const { deps } = createTestCli()
    let running = 0
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, (_, i) =>
        withTokenLock(deps, async () => {
          expect(++running).toBe(1)
          await deps.sleep(0)
          running--
          if (i % 2 === 0) throw new Error('failed')
        }),
      ),
    )
    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(2)
  })

  it('強制終了したプロセスが残したロックは、時間が過ぎたら奪う', async () => {
    const cli = createTestCli()
    writeFileSync(lockFile(cli), 'dead')
    const past = new Date(Date.now() - 10 * 60_000)
    utimesSync(lockFile(cli), past, past)
    await expect(withTokenLock(cli.deps, async () => 'ok')).resolves.toBe('ok')
  })

  it('持ち主のプロセスが終わっていれば、すぐに奪う。動いていれば待つ', async () => {
    const cli = createTestCli()
    const { pid } = spawnSync(process.execPath, ['-e', ''])
    writeFileSync(lockFile(cli), `x ${pid} ${hostname()}`)
    await expect(withTokenLock(cli.deps, async () => 'ok')).resolves.toBe('ok')
    expect(cli.deps.sleep).not.toHaveBeenCalled()

    writeFileSync(lockFile(cli), `x ${process.pid} ${hostname()}`)
    vi.mocked(cli.deps.sleep).mockImplementationOnce(async () => rmSync(lockFile(cli)))
    await expect(withTokenLock(cli.deps, async () => 'ok')).resolves.toBe('ok')
    expect(cli.deps.sleep).toHaveBeenCalledOnce()
  })

  it('持っている間は更新時刻を書き換え、長くかかっても奪われないようにする', async () => {
    const cli = createTestCli()
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    try {
      await withTokenLock(cli.deps, async () => {
        utimesSync(lockFile(cli), 0, 0)
        vi.advanceTimersByTime(20_000)
        await vi.waitFor(() => expect(statSync(lockFile(cli)).mtimeMs).toBeGreaterThan(0))
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('奪われたロックは消さない', async () => {
    const cli = createTestCli()
    await withTokenLock(cli.deps, async () => writeFileSync(lockFile(cli), 'other'))
    expect(readFileSync(lockFile(cli), 'utf8')).toBe('other')
  })
})
