import { createHash } from 'node:crypto'
import { chmodSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { waitForApproval } from './browser-login'
import { BASE_URL, createTestCli, jsonResponse, ME, TOKEN, TOKEN_INFO } from './test-helpers'

type TestCli = ReturnType<typeof createTestCli>

const readConfig = (cli: TestCli) => readFileSync(path.join(cli.configDir, 'config.json'), 'utf8')
const credentialsFile = (cli: TestCli) => path.join(cli.configDir, 'credentials.json')

/** ブラウザの代わりに、承認画面の URL を受け取ってコールバックを呼ぶ */
function approveInBrowser(cli: TestCli, extra: Record<string, string> = {}) {
  const seen: { authorize?: URL } = {}
  cli.deps.openBrowser = (value) => {
    const url = new URL(value)
    seen.authorize = url
    const query = new URLSearchParams({ code: 'the-code', state: url.searchParams.get('state')!, ...extra })
    void fetch(`http://127.0.0.1:${url.searchParams.get('port')}/callback?${query}`)
  }
  return seen
}

async function loginWithToken(cli: TestCli, ...options: string[]) {
  cli.deps.readStdin = async () => `${TOKEN}\n`
  cli.fetchMock.mockImplementation(async () => jsonResponse(ME))
  return cli.run('auth', 'login', '--with-token', '--base-url', BASE_URL, ...options)
}

describe('auth login（ブラウザ）', () => {
  it('承認で受け取ったコードをトークンに交換し、キーチェーンに保存する', async () => {
    const cli = createTestCli()
    const browser = approveInBrowser(cli)
    cli.fetchMock
      .mockResolvedValueOnce(jsonResponse({ token: TOKEN_INFO, value: TOKEN }, 201))
      .mockResolvedValueOnce(jsonResponse(ME))

    const { exitCode, stdout, stderr } = await cli.run('auth', 'login', '--base-url', `${BASE_URL}/`)

    expect(exitCode).toBe(0)
    expect(JSON.parse(stdout)).toEqual(ME)
    expect(browser.authorize?.origin).toBe(BASE_URL)
    expect(browser.authorize?.pathname).toBe('/cli/authorize')

    const exchange = cli.request(0)
    expect(exchange).toMatchObject({ url: `${BASE_URL}/api/cli/auth/exchange`, method: 'POST' })
    expect(exchange.headers.get('authorization')).toBeNull()
    const { code, codeVerifier } = exchange.body as { code: string; codeVerifier: string }
    expect(code).toBe('the-code')
    expect(createHash('sha256').update(codeVerifier).digest('base64url')).toBe(
      browser.authorize?.searchParams.get('code_challenge'),
    )

    expect(cli.keyring.values.get('default')).toBe(TOKEN)
    expect(existsSync(credentialsFile(cli))).toBe(false)
    for (const text of [stdout, stderr, readConfig(cli)]) expect(text).not.toContain(TOKEN)
    expect(JSON.parse(readConfig(cli)).profiles.default).toMatchObject({
      baseUrl: BASE_URL,
      token: { storage: 'keyring', name: 'laptop', identifierHint: 'WXYZ' },
    })
  })

  it('設定ファイルに書けないなら、トークンを発行させない', async () => {
    const cli = createTestCli()
    approveInBrowser(cli)
    writeFileSync(path.join(cli.configDir, 'file'), '')
    cli.deps.env['SEITON_CONFIG_DIR'] = path.join(cli.configDir, 'new')
    cli.deps.openBrowser = ((open) => (url: string) => {
      cli.deps.env['SEITON_CONFIG_DIR'] = path.join(cli.configDir, 'file', 'x')
      open(url)
    })(cli.deps.openBrowser)
    expect((await cli.run('auth', 'login', '--base-url', BASE_URL)).exitCode).toBe(8)
    expect(cli.fetchMock).not.toHaveBeenCalled()
  })

  it('state が違うコールバックは無視し、正しいものを待ち続ける', async () => {
    const result = waitForApproval(BASE_URL, (value) => {
      const { searchParams } = new URL(value)
      const callback = `http://127.0.0.1:${searchParams.get('port')}/callback`
      void fetch(`${callback}?code=evil&state=wrong`).then(async (res) => {
        expect(res.status).toBe(404)
        await fetch(`${callback}?code=good&state=${searchParams.get('state')}`)
      })
    })
    await expect(result).resolves.toMatchObject({ code: 'good' })
  })

  it('ブラウザでキャンセルされたら終了する', async () => {
    const result = waitForApproval(BASE_URL, (value) => {
      const { searchParams } = new URL(value)
      void fetch(
        `http://127.0.0.1:${searchParams.get('port')}/callback?error=access_denied&state=${searchParams.get('state')}`,
      )
    })
    await expect(result).rejects.toMatchObject({ code: 'LOGIN_DENIED', exitCode: 3 })
  })

  it('承認されないまま時間が過ぎたら終了する', async () => {
    await expect(waitForApproval(BASE_URL, () => {}, 10)).rejects.toMatchObject({ code: 'LOGIN_TIMEOUT' })
  })
})

describe('auth login --with-token', () => {
  it('stdin のトークンを確かめてから保存する', async () => {
    const cli = createTestCli()
    expect((await loginWithToken(cli)).exitCode).toBe(0)
    expect(cli.keyring.values.get('default')).toBe(TOKEN)
  })

  it('サーバーに拒否されたトークンや、形式の違う値は保存しない', async () => {
    const cli = createTestCli()
    cli.deps.readStdin = async () => TOKEN
    cli.fetchMock.mockResolvedValue(jsonResponse({ error: 'Unauthorized', code: 'TOKEN_INVALID' }, 401))
    expect((await cli.run('auth', 'login', '--with-token', '--base-url', BASE_URL)).exitCode).toBe(3)

    cli.deps.readStdin = async () => 'ghp_something'
    const { exitCode, stderr } = await cli.run('auth', 'login', '--with-token', '--base-url', BASE_URL)
    expect(exitCode).toBe(2)
    expect(stderr).not.toContain('ghp_something')
    expect(cli.keyring.values.size).toBe(0)
  })
})

describe('トークンの保管', () => {
  it('キーチェーンが使えなければ、警告して本人だけが読めるファイルに保存する', async () => {
    const cli = createTestCli()
    cli.deps.stores.keyring.set = async () => {
      throw new Error('no secret service')
    }
    const { exitCode, stderr } = await loginWithToken(cli)

    expect(exitCode).toBe(0)
    expect(stderr).toContain('keychain is not available')
    expect(statSync(credentialsFile(cli)).mode & 0o777).toBe(0o600)

    expect((await cli.run('whoami')).exitCode).toBe(0)
    expect(cli.request(cli.fetchMock.mock.calls.length - 1).headers.get('authorization')).toBe(`Bearer ${TOKEN}`)

    chmodSync(credentialsFile(cli), 0o644)
    expect((await cli.run('whoami')).stderr).toContain('readable by other users')
  })

  it('保管先を変えてログインし直すと、前の保管先から消す', async () => {
    const cli = createTestCli()
    await loginWithToken(cli)
    await loginWithToken(cli, '--storage', 'file')
    expect(cli.keyring.values.size).toBe(0)
    expect(readFileSync(credentialsFile(cli), 'utf8')).toContain(TOKEN)
  })

  it('SEITON_TOKEN があれば、キーチェーンを読まない', async () => {
    const cli = createTestCli()
    await loginWithToken(cli)
    const get = vi.spyOn(cli.deps.stores.keyring, 'get')
    cli.deps.env['SEITON_TOKEN'] = TOKEN
    const { stdout } = await cli.run('auth', 'status')
    expect(JSON.parse(stdout)).toMatchObject({ tokenSource: 'env', baseUrl: BASE_URL, profile: 'default' })
    expect(get).not.toHaveBeenCalled()
  })

  it('保存したトークンを、ログイン先と違うサーバーに送らない', async () => {
    const cli = createTestCli()
    await loginWithToken(cli)
    cli.fetchMock.mockClear()
    const { exitCode } = await cli.run('whoami', '--base-url', 'https://evil.example.com')
    expect(exitCode).toBe(3)
    expect(cli.fetchMock).not.toHaveBeenCalled()
  })

  it('別のサーバーへのログインが途中で失敗しても、新しいトークンを前のサーバーに送らない', async () => {
    const cli = createTestCli()
    await loginWithToken(cli)
    // トークンの保存までは成功し、その後の設定ファイルの書き込みに失敗する
    cli.deps.stores.keyring.set = async (profile, value) => {
      cli.keyring.values.set(profile, value)
      cli.deps.env['SEITON_CONFIG_DIR'] = path.join(cli.configDir, 'config.json', 'broken')
    }
    const failed = await loginWithToken(cli, '--base-url', 'https://other.example.com')
    expect(failed.exitCode).toBe(8)

    cli.deps.env['SEITON_CONFIG_DIR'] = cli.configDir
    cli.fetchMock.mockClear()
    expect((await cli.run('whoami')).exitCode).toBe(3)
    expect(cli.fetchMock).not.toHaveBeenCalled()
  })

  it('SEITON_PROFILE で選べ、空なら既定の設定を使う', async () => {
    const cli = createTestCli()
    await loginWithToken(cli)
    cli.deps.env['SEITON_PROFILE'] = ''
    expect((await cli.run('whoami')).exitCode).toBe(0)
    cli.deps.env['SEITON_PROFILE'] = 'staging'
    expect((await cli.run('whoami')).exitCode).toBe(3)
  })

  it('--profile ごとに別のトークンを持つ', async () => {
    const cli = createTestCli()
    await loginWithToken(cli, '--profile', 'staging')
    expect([...cli.keyring.values.keys()]).toEqual(['staging'])
    expect((await cli.run('whoami')).exitCode).toBe(3)
    expect((await cli.run('whoami', '--profile', 'staging')).exitCode).toBe(0)
  })
})

describe('auth logout', () => {
  it('--with-token で渡されたトークンは、消すだけで失効しない', async () => {
    const cli = createTestCli()
    await loginWithToken(cli)
    cli.fetchMock.mockClear()
    const { exitCode, stdout, stderr } = await cli.run('auth', 'logout')
    expect(exitCode).toBe(0)
    expect(JSON.parse(stdout)).toEqual({ loggedOut: true, revoked: false })
    expect(stderr).toContain('still valid')
    expect(cli.fetchMock).not.toHaveBeenCalled()
    expect(cli.keyring.values.size).toBe(0)
    expect((await cli.run('whoami')).exitCode).toBe(3)
  })

  it('キーチェーンから消せなければ、ログアウト済みにしない', async () => {
    const cli = createTestCli()
    await loginWithToken(cli)
    cli.deps.stores.keyring.delete = async () => {
      throw new Error('locked')
    }
    expect((await cli.run('auth', 'logout')).exitCode).toBe(8)
    expect(JSON.parse(readConfig(cli)).profiles.default.token).toBeDefined()
  })
})

describe('ブラウザログインで発行したトークンの失効', () => {
  const token = (n: number) => `seiton_pat_${String(n).repeat(43)}`

  /** 何度でもログインできる CLI。発行するトークンは毎回変わる */
  function createLoginCli() {
    const cli = createTestCli()
    approveInBrowser(cli)
    let issued = 0
    const respond = { revoke: () => jsonResponse({ success: true }) }
    cli.fetchMock.mockImplementation(async (input) => {
      const { pathname } = new URL(String(input))
      if (pathname === '/api/cli/auth/exchange') {
        return jsonResponse({ token: { ...TOKEN_INFO, name: `laptop-${++issued}` }, value: token(issued) }, 201)
      }
      return pathname === '/api/me/token' ? respond.revoke() : jsonResponse(ME)
    })
    const revocations = () =>
      cli.fetchMock.mock.calls
        .map((_, i) => cli.request(i))
        .filter(({ method }) => method === 'DELETE')
        .map(({ url, headers }) => [url, headers.get('authorization')])
    const login = (...options: string[]) => cli.run('auth', 'login', '--base-url', BASE_URL, ...options)
    return { cli, respond, revocations, login }
  }

  it('ログアウトすると、手元から消してサーバー側でも失効する', async () => {
    const { cli, revocations, login } = createLoginCli()
    await login()

    const { exitCode, stdout } = await cli.run('auth', 'logout')

    expect(exitCode).toBe(0)
    expect(JSON.parse(stdout)).toEqual({ loggedOut: true, revoked: true })
    expect(revocations()).toEqual([[`${BASE_URL}/api/me/token`, `Bearer ${token(1)}`]])
    expect(cli.keyring.values.size).toBe(0)
  })

  it('ログインし直すと、新しいトークンを保存してから古いものだけを失効する', async () => {
    const { cli, revocations, login } = createLoginCli()
    await login()
    expect(revocations()).toEqual([])

    expect((await login()).exitCode).toBe(0)

    expect(revocations()).toEqual([[`${BASE_URL}/api/me/token`, `Bearer ${token(1)}`]])
    expect(cli.keyring.values.get('default')).toBe(token(2))
  })

  it('別のサーバーにログインし直すと、古いトークンは元のサーバーにだけ送る', async () => {
    const { revocations, login } = createLoginCli()
    await login()
    await login('--base-url', 'https://other.example.com')
    expect(revocations()).toEqual([[`${BASE_URL}/api/me/token`, `Bearer ${token(1)}`]])
  })

  it('新しいトークンを保存できなければ、古いものを失効しない', async () => {
    const { cli, revocations, login } = createLoginCli()
    await login()
    cli.deps.stores.keyring.set = cli.deps.stores.file.set = async () => {
      throw new Error('disk full')
    }
    expect((await login()).exitCode).not.toBe(0)
    expect(revocations()).toEqual([])
  })

  it('--profile の違うログインは失効しない', async () => {
    const { revocations, login } = createLoginCli()
    await login()
    await login('--profile', 'staging')
    expect(revocations()).toEqual([])
  })

  it('発行済みのトークンを --with-token で渡し直しても失効せず、別のトークンに替えたら失効する', async () => {
    const { cli, revocations, login } = createLoginCli()
    await login()
    cli.deps.readStdin = async () => token(1)
    await login('--with-token')
    expect(revocations()).toEqual([])

    cli.deps.readStdin = async () => TOKEN
    await login('--with-token')
    expect(revocations()).toEqual([[`${BASE_URL}/api/me/token`, `Bearer ${token(1)}`]])
  })

  it('失効できなくても、ログアウトは終えて、手動での失効を案内する', async () => {
    const { cli, respond, login } = createLoginCli()
    await login()
    respond.revoke = () => jsonResponse({ error: 'Not Found' }, 404)

    const { exitCode, stdout, stderr } = await cli.run('auth', 'logout')

    expect(exitCode).toBe(0)
    expect(JSON.parse(stdout)).toEqual({ loggedOut: true, revoked: false })
    expect(stderr).toContain(`${BASE_URL}/settings/api-tokens`)
    expect(stderr).not.toContain(token(1))
    expect(cli.keyring.values.size).toBe(0)
  })

  it('期限切れのトークンなら、警告せずに終える', async () => {
    const { cli, respond, login } = createLoginCli()
    await login()
    respond.revoke = () => jsonResponse({ error: 'expired', code: 'TOKEN_EXPIRED' }, 401)

    const { stdout, stderr } = await cli.run('auth', 'logout')

    expect(JSON.parse(stdout)).toEqual({ loggedOut: true, revoked: true })
    expect(stderr).toBe('')
  })
})

describe('接続先', () => {
  it.each(['http://seiton.example.com', 'ftp://x', 'nope', 'https://a.example.com/path', 'https://u:p@a.example.com'])(
    '%s は拒否する',
    async (url) => {
      const cli = createTestCli({ SEITON_TOKEN: TOKEN })
      expect((await cli.run('whoami', '--base-url', url)).exitCode).toBe(2)
      expect(cli.fetchMock).not.toHaveBeenCalled()
    },
  )

  it('自分のマシンには http で接続できる', async () => {
    const cli = createTestCli({ SEITON_TOKEN: TOKEN, SEITON_BASE_URL: 'http://localhost:3000' })
    cli.fetchMock.mockResolvedValue(jsonResponse(ME))
    expect((await cli.run('whoami')).exitCode).toBe(0)
  })
})

describe('前段プロキシの通過', () => {
  const SA = 'cli@example.iam.gserviceaccount.com'
  const iapOptions = ['--proxy-auth', 'gcp-iap-self-signed-jwt', '--proxy-service-account', SA]

  it('IAP: リクエストの URL（クエリを除く）を宛先とする JWT を付ける', async () => {
    const cli = createTestCli()
    await loginWithToken(cli, '--proxy-auth', 'none')
    cli.fetchMock.mockImplementation(async (url) =>
      String(url).startsWith('https://iamcredentials.googleapis.com/')
        ? jsonResponse({ signedJwt: 'signed' })
        : jsonResponse(ME),
    )
    cli.deps.readStdin = async () => TOKEN
    await cli.run('auth', 'login', '--with-token', ...iapOptions)

    // 設定は保存され、以後のコマンドでも使われる
    cli.fetchMock.mockClear()
    expect((await cli.run('credential', 'list', '--status', 'all')).exitCode).toBe(0)
    const sign = cli.request(0)
    expect(sign.headers.get('authorization')).toBe('Bearer gcloud-access-token')
    const payload = JSON.parse((sign.body as { payload: string }).payload)
    expect(payload).toMatchObject({ iss: SA, sub: SA, aud: `${BASE_URL}/api/inventory/credentials` })
    expect(payload.exp - payload.iat).toBe(3600)

    const request = cli.request(1)
    expect(request.headers.get('proxy-authorization')).toBe('Bearer signed')
    expect(request.headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
  })

  const respondWithSigning = (cli: TestCli) =>
    cli.fetchMock.mockImplementation(async (url) =>
      String(url).includes(':signJwt')
        ? jsonResponse({ signedJwt: 'signed' })
        : String(url).endsWith('/exchange')
          ? jsonResponse({ token: TOKEN_INFO, value: TOKEN }, 201)
          : jsonResponse(ME),
    )
  const savedProxyAuth = (cli: TestCli) => JSON.parse(readConfig(cli)).profiles.default.proxyAuth

  it('IAP: 承認時に渡されたサービスアカウントを、指定なしで使う', async () => {
    const cli = createTestCli()
    approveInBrowser(cli, { iap_service_account: SA })
    respondWithSigning(cli)
    const { exitCode, stderr } = await cli.run('auth', 'login', '--base-url', BASE_URL)
    expect(exitCode, stderr).toBe(0)
    expect(cli.request(1).url).toBe(`${BASE_URL}/api/cli/auth/exchange`)
    expect(cli.request(1).headers.get('proxy-authorization')).toBe('Bearer signed')
    expect(Object.keys(cli.request(1).body as object).sort()).toEqual(['code', 'codeVerifier'])
    expect(savedProxyAuth(cli)).toEqual({ mode: 'gcp-iap-self-signed-jwt', serviceAccount: SA })
    expect(stderr).toContain(SA)
  })

  it.each([
    ['サービスアカウントでない値', { iap_service_account: 'x@example.com/../y' }, [], { mode: 'none' }],
    ['利用者が方式を指定した', { iap_service_account: SA }, ['--proxy-auth', 'none'], { mode: 'none' }],
  ])('IAP: 渡された値を使わない（%s）', async (_name, extra, options, expected) => {
    const cli = createTestCli()
    approveInBrowser(cli, extra)
    respondWithSigning(cli)
    expect((await cli.run('auth', 'login', '--base-url', BASE_URL, ...options)).exitCode).toBe(0)
    expect(savedProxyAuth(cli)).toEqual(expected)
  })

  it('IAP: 保存済みのサービスアカウントは、承認時に渡されたもので置き換える', async () => {
    const cli = createTestCli()
    respondWithSigning(cli)
    cli.deps.readStdin = async () => TOKEN
    const old = ['--proxy-auth', 'gcp-iap-self-signed-jwt', '--proxy-service-account', 'old@example.iam.gserviceaccount.com']
    await cli.run('auth', 'login', '--with-token', '--base-url', BASE_URL, ...old)
    approveInBrowser(cli, { iap_service_account: SA })
    expect((await cli.run('auth', 'login')).exitCode).toBe(0)
    expect(savedProxyAuth(cli)).toEqual({ mode: 'gcp-iap-self-signed-jwt', serviceAccount: SA })
  })

  it('IAP: 保存済みの static は、渡された値で置き換えない', async () => {
    const cli = createTestCli({ SEITON_PROXY_TOKEN: 'proxy' })
    await loginWithToken(cli, '--proxy-auth', 'static')
    respondWithSigning(cli)
    approveInBrowser(cli, { iap_service_account: SA })
    expect((await cli.run('auth', 'login')).exitCode).toBe(0)
    expect(savedProxyAuth(cli)).toEqual({ mode: 'static' })
  })

  it('保存した設定を、別の接続先には使わない', async () => {
    const cli = createTestCli({ SEITON_PROXY_TOKEN: 'proxy' })
    await loginWithToken(cli, '--proxy-auth', 'static')
    cli.deps.env['SEITON_TOKEN'] = TOKEN
    cli.fetchMock.mockClear()
    expect((await cli.run('whoami', '--base-url', 'https://other.example.com')).exitCode).toBe(0)
    expect(cli.request().headers.get('proxy-authorization')).toBeNull()
  })

  it('IAP: 同じ宛先への繰り返しでは署名し直さない', async () => {
    const cli = createTestCli()
    cli.deps.readStdin = async () => TOKEN
    cli.fetchMock.mockImplementation(async (url) =>
      String(url).includes(':signJwt')
        ? jsonResponse({ signedJwt: 'signed' })
        : String(url).endsWith('/scan')
          ? jsonResponse({ scanLogId: 'log-1' })
          : jsonResponse({ ...ME, status: cli.fetchMock.mock.calls.length < 8 ? 'running' : 'success' }),
    )
    await cli.run('auth', 'login', '--with-token', '--base-url', BASE_URL, ...iapOptions)
    cli.fetchMock.mockClear()
    expect((await cli.run('integration', 'scan', 'i', '--wait')).exitCode).toBe(0)
    const urls = cli.fetchMock.mock.calls.map(([url]) => String(url))
    expect(urls.filter((url) => url.includes(':signJwt'))).toHaveLength(2)
    expect(urls.filter((url) => url.endsWith('/log-1')).length).toBeGreaterThan(2)
  })

  it('IAP: 署名できなければ必要な権限を案内する', async () => {
    const cli = createTestCli()
    cli.deps.readStdin = async () => TOKEN
    cli.fetchMock.mockResolvedValue(jsonResponse({ error: {} }, 403))
    const { exitCode, stderr } = await cli.run('auth', 'login', '--with-token', '--base-url', BASE_URL, ...iapOptions)
    expect(exitCode).toBe(8)
    expect(JSON.parse(stderr).error).toMatchObject({ code: 'PROXY_AUTH' })
    expect(stderr).toContain('serviceAccountTokenCreator')
  })

  it('static: SEITON_PROXY_TOKEN の値を付ける', async () => {
    const cli = createTestCli({ SEITON_PROXY_TOKEN: 'proxy' })
    await loginWithToken(cli, '--proxy-auth', 'static')
    expect(cli.request().headers.get('proxy-authorization')).toBe('Bearer proxy')
  })

  it('IAP の指定にはサービスアカウントが必要', async () => {
    const cli = createTestCli()
    expect((await loginWithToken(cli, '--proxy-auth', 'gcp-iap-self-signed-jwt')).exitCode).toBe(2)
  })
})
