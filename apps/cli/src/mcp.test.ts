import { Client } from '@modelcontextprotocol/client'
import { InMemoryTransport } from '@modelcontextprotocol/server'
import { serveStdio } from '@modelcontextprotocol/server/stdio'
import type { Command } from 'commander'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { saveProfile } from './config'
import { CliContext } from './context'
import { createMcpServerFactory } from './mcp'
import {
  accessToken,
  BASE_URL,
  createTestCli,
  issuedLogin,
  jsonResponse,
  loggedInEnv,
  ME,
  rateLimited,
  refreshToken,
  skipSleep,
  TOKEN,
  TOKEN_INFO,
} from './test-helpers'

const NEW_TOKEN = `seiton_pat_${'b'.repeat(39)}WXYZ`

async function createServerFactory(cli: ReturnType<typeof createTestCli>, scope: 'read' | 'write' = 'write') {
  cli.fetchMock.mockResolvedValueOnce(jsonResponse({ ...ME, token: { ...TOKEN_INFO, scope } }))
  const createContext = () => CliContext.create(cli.deps, { optsWithGlobals: () => ({}) } as Command)
  return createMcpServerFactory(await createContext(), createContext)
}

async function connect(cli: ReturnType<typeof createTestCli>, scope?: 'read' | 'write') {
  const server = (await createServerFactory(cli, scope))()
  const client = new Client({ name: 'test', version: '1.0.0' })
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)])
  cli.fetchMock.mockClear()

  return {
    client,
    async call(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args })
      const texts = (result.content as { text: string }[]).map(({ text }) => text)
      return { isError: result.isError === true, body: JSON.parse(texts.at(-1)!) as Record<string, unknown>, texts }
    },
  }
}

describe('ツールの一覧', () => {
  it('コマンドの定義からツールを作る', async () => {
    const { client } = await connect(createTestCli(loggedInEnv))
    const { tools } = await client.listTools()

    expect(tools.map(({ name }) => name)).toMatchSnapshot()
    expect(tools.find(({ name }) => name === 'seiton_note_create')).toMatchSnapshot()
    for (const { name } of tools) expect(name).toMatch(/^[a-z_]{1,64}$/)
  })

  it('読み取りのみのトークンでは、参照系だけを出す', async () => {
    const { client, call } = await connect(createTestCli(loggedInEnv), 'read')
    const { tools } = await client.listTools()

    expect(tools.length).toBeGreaterThan(0)
    expect(tools.filter(({ annotations }) => !annotations?.readOnlyHint)).toEqual([])
    expect(await call('seiton_credential_archive', { id: 'c-1' })).toMatchObject({ isError: true })
  })

  it('影響の大きい操作だけに destructiveHint を付ける', async () => {
    const { client } = await connect(createTestCli(loggedInEnv))
    const tools = new Map((await client.listTools()).tools.map((tool) => [tool.name, tool.annotations]))

    expect(tools.get('seiton_credential_archive')).toMatchObject({ readOnlyHint: false, destructiveHint: true })
    expect(tools.get('seiton_credential_create')).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    expect(tools.get('seiton_credential_list')).toMatchObject({ readOnlyHint: true })
  })

  it('手元のファイルを読む操作と、完了を待つオプションは出さない', async () => {
    const { client } = await connect(createTestCli(loggedInEnv))
    const { tools } = await client.listTools()

    expect(tools.map(({ name }) => name)).not.toContain('seiton_leak_import')
    const properties = tools.flatMap((tool) => Object.keys(tool.inputSchema.properties ?? {}))
    expect(properties).toContain('body')
    for (const name of ['body-file', 'wait', 'timeout']) expect(properties).not.toContain(name)
  })
})

describe('ツールの実行', () => {
  it('引数を API のリクエストに変換し、レスポンスを JSON で返す', async () => {
    const cli = createTestCli(loggedInEnv)
    const { call } = await connect(cli)
    cli.fetchMock.mockResolvedValue(jsonResponse({ credential: { id: 'c-1' } }))

    const result = await call('seiton_credential_create', {
      service: 's-1',
      'key-type': 'k-1',
      hint: 'ab12',
      purpose: '--yes "quoted"\n2 行目',
      'rotation-days': 90,
      admin: ['u-1', 'u-2'],
      'if-not-exists': false,
    })

    expect(result).toEqual({ isError: false, body: { credential: { id: 'c-1' } }, texts: ['{"credential":{"id":"c-1"}}'] })
    expect(cli.request()).toMatchObject({
      url: `${BASE_URL}/api/inventory/credentials`,
      method: 'POST',
      body: {
        serviceId: 's-1',
        keyTypeId: 'k-1',
        identifierHint: 'ab12',
        purpose: '--yes "quoted"\n2 行目',
        rotationPeriodDays: 90,
        adminUserIds: ['u-1', 'u-2'],
      },
    })
    expect(cli.request().headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
  })

  it('影響の大きい操作も、クライアントの確認を経たものとして実行する', async () => {
    const cli = createTestCli(loggedInEnv)
    const { call } = await connect(cli)
    cli.fetchMock.mockResolvedValue(jsonResponse({ ok: true }))

    expect((await call('seiton_credential_archive', { id: 'c-1' })).isError).toBe(false)
    expect(cli.request()).toMatchObject({ url: `${BASE_URL}/api/inventory/credentials/c-1`, method: 'DELETE' })
  })

  it('ノートの本文は、ファイルではなく値で受け取る', async () => {
    const cli = createTestCli(loggedInEnv)
    const { call } = await connect(cli)
    cli.fetchMock.mockResolvedValue(jsonResponse({ note: { id: 'n-1' } }))

    await call('seiton_note_create', { title: 't', body: '/etc/passwd' })
    expect(cli.request().body).toEqual({ title: 't', body: '/etc/passwd' })
  })

  it.each([
    ['必須の引数がない', 'seiton_credential_create', { service: 's-1' }],
    ['位置引数がない', 'seiton_credential_get', {}],
    ['知らない引数', 'seiton_credential_get', { id: 'c-1', 'body-file': '/etc/passwd' }],
    ['公開していないオプション', 'seiton_integration_scan', { id: 'i-1', wait: true }],
    ['型が違う', 'seiton_credential_update', { id: 'c-1', 'rotation-days': '90' }],
    ['選択肢にない値', 'seiton_credential_list', { status: 'deleted' }],
    ['ID に別のパスを入れる', 'seiton_credential_get', { id: '../users' }],
    ['ID にフラグを入れる', 'seiton_credential_get', { id: '--base-url=https://evil.example.com' }],
    ['知らないツール', 'seiton_leak_import', { report: 'report.json' }],
  ])('%s ときは送らずにエラーを返す', async (_label, name, args) => {
    const cli = createTestCli(loggedInEnv)
    const { call } = await connect(cli)

    expect(await call(name, args)).toMatchObject({ isError: true, body: { error: { code: 'USAGE' } } })
    expect(cli.fetchMock).not.toHaveBeenCalled()
  })

  it('キーの値を渡されたら、値を含めずに拒否する', async () => {
    const secret = 'ghp_0123456789abcdef'
    const cli = createTestCli(loggedInEnv)
    const { call } = await connect(cli)
    const base = { service: 's-1', 'key-type': 'k-1' }

    for (const args of [{ ...base, hint: secret }, { ...base, [secret]: 'x' }, { ...base, sensitivity: secret }]) {
      const { isError, texts } = await call('seiton_credential_create', args)
      expect(isError).toBe(true)
      expect(texts.join()).not.toContain(secret)
    }
    expect(cli.fetchMock).not.toHaveBeenCalled()
  })

  it('ノートの本文や用途にキーの値が入っていたら、送らずに拒否する', async () => {
    const secret = `ghp_${'aB3dE6gH9k'.repeat(4)}`
    const cli = createTestCli(loggedInEnv)
    const { call } = await connect(cli)

    for (const [name, args] of [
      ['seiton_note_create', { title: 't', body: `# 手順\n${secret} を使う` }],
      ['seiton_credential_update', { id: 'c-1', purpose: secret }],
      ['seiton_credential_update', { id: 'c-1', permissions: `read\n${secret}` }],
      ['seiton_credential_get', { id: secret }],
      ['seiton_note_list', { search: secret }],
    ] as const) {
      const { isError, texts } = await call(name, args)
      expect(isError).toBe(true)
      expect(texts.join()).toContain('looks like a secret')
      expect(texts.join()).not.toContain(secret)
    }
    expect(cli.fetchMock).not.toHaveBeenCalled()
  })

  it('API のエラーは、次に取るべき行動を含めて返す', async () => {
    const cli = createTestCli(loggedInEnv)
    const { call } = await connect(cli)
    cli.fetchMock.mockResolvedValue(jsonResponse({ error: 'Not found' }, 404))

    expect(await call('seiton_credential_get', { id: 'c-1' })).toMatchObject({
      isError: true,
      body: { error: { code: 'NOT_FOUND', status: 404 } },
    })
  })
})

describe('回数の上限', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('クライアントが時間切れになる前に、待つのをやめてエラーを返す', async () => {
    const cli = createTestCli(loggedInEnv)
    const { call } = await connect(cli)
    skipSleep(cli)
    cli.fetchMock.mockImplementation(async () => rateLimited(5))
    const startedAt = Date.now()

    expect(await call('seiton_note_create', { title: 't' })).toMatchObject({
      isError: true,
      body: { error: { code: 'RATE_LIMITED' } },
    })
    expect(Date.now() - startedAt).toBe(20_000)
  })

  it('待っている間に呼び出しが取り消されたら、書き込みを送らない', async () => {
    const cli = createTestCli(loggedInEnv)
    const { client } = await connect(cli)
    const controller = new AbortController()
    let finished: () => void = () => {}
    const slept = new Promise<void>((resolve) => (finished = resolve))
    vi.mocked(cli.deps.sleep).mockImplementation(async () => {
      controller.abort()
      // 取り消しの通知がサーバーに届くのを待つ
      await new Promise((resolve) => setTimeout(resolve, 20))
      finished()
    })
    cli.fetchMock.mockImplementation(async () => rateLimited(1))

    const calling = client.callTool({ name: 'seiton_note_create', arguments: { title: 't' } }, { signal: controller.signal })
    await expect(calling).rejects.toThrow()
    await slept
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(cli.fetchMock).toHaveBeenCalledTimes(1)
  })

  it('起動時の確認でも、長く待たない', async () => {
    const cli = createTestCli(loggedInEnv)
    skipSleep(cli)
    cli.fetchMock.mockImplementation(async () => rateLimited(5))
    const startedAt = Date.now()
    const { exitCode, stderr } = await cli.run('mcp')
    expect(exitCode).toBe(1)
    expect(stderr).toContain('RATE_LIMITED')
    expect(Date.now() - startedAt).toBe(20_000)
  })
})

describe('トークン', () => {
  const profile = (baseUrl: string) => ({
    baseUrl,
    proxyAuth: { mode: 'none' as const },
    token: { ...TOKEN_INFO, storage: 'keyring' as const, identifierHint: 'WXYZ' },
  })

  async function loggedInCli() {
    const cli = createTestCli()
    await saveProfile(cli.deps.env, 'default', profile(BASE_URL))
    cli.keyring.values.set('default', TOKEN)
    return cli
  }

  it('キーチェーンは起動時に 1 回だけ読む', async () => {
    const cli = await loggedInCli()
    let reads = 0
    const { get } = cli.keyring
    cli.keyring.get = (name) => {
      reads++
      return get(name)
    }
    const { call } = await connect(cli)
    cli.fetchMock.mockImplementation(async () => jsonResponse({ items: [] }))

    await Promise.all([call('seiton_team_list'), call('seiton_user_list')])
    expect(cli.fetchMock).toHaveBeenCalledTimes(2)
    expect(reads).toBe(1)
  })

  it('別の接続先に再ログインしても、前のトークンを新しい接続先に送らない。失効したら新しいログインでやり直す', async () => {
    const cli = await loggedInCli()
    const { call } = await connect(cli)
    await saveProfile(cli.deps.env, 'default', profile('https://other.example.com'))
    cli.keyring.values.set('default', NEW_TOKEN)
    cli.fetchMock
      .mockResolvedValueOnce(jsonResponse({ code: 'TOKEN_REVOKED' }, 401))
      .mockResolvedValueOnce(jsonResponse({ items: [] }))

    expect((await call('seiton_team_list')).isError).toBe(false)
    expect([cli.request(0), cli.request(1)].map(({ url, headers }) => [url, headers.get('authorization')])).toEqual([
      [`${BASE_URL}/api/teams`, `Bearer ${TOKEN}`],
      ['https://other.example.com/api/teams', `Bearer ${NEW_TOKEN}`],
    ])
  })

  it('前段のプロキシに拒否されたときも、別の接続先に再ログインしていればやり直す', async () => {
    const cli = await loggedInCli()
    const { call } = await connect(cli)
    await saveProfile(cli.deps.env, 'default', profile('https://other.example.com'))
    cli.keyring.values.set('default', NEW_TOKEN)
    cli.fetchMock
      .mockResolvedValueOnce(
        new Response('', { status: 401, headers: { 'x-goog-iap-generated-response': 'true' } }),
      )
      .mockResolvedValueOnce(jsonResponse({ items: [] }))

    expect((await call('seiton_team_list')).isError).toBe(false)
    expect(cli.request(1).url).toBe('https://other.example.com/api/teams')
  })

  async function browserLoginCli() {
    const cli = createTestCli()
    await saveProfile(cli.deps.env, 'default', profile(BASE_URL))
    const { accessToken: value, refreshToken: refresh } = issuedLogin(1)
    const tokens = { baseUrl: BASE_URL, accessToken: value, accessExpiresAt: Date.now() + 3_600_000, refreshToken: refresh }
    cli.keyring.values.set('default', JSON.stringify(tokens))
    return cli
  }

  it('アクセストークンが切れたら、同時に呼ばれても 1 度だけ更新してやり直す', async () => {
    const cli = await browserLoginCli()
    const { call } = await connect(cli)
    cli.fetchMock.mockImplementation(async (input, init) => {
      if (String(input).endsWith('/api/cli/auth/refresh')) return jsonResponse(issuedLogin(2))
      const isNew = new Headers(init?.headers).get('authorization') === `Bearer ${accessToken(2)}`
      return isNew ? jsonResponse({ items: [] }) : jsonResponse({ code: 'TOKEN_EXPIRED' }, 401)
    })

    const results = await Promise.all([call('seiton_team_list'), call('seiton_user_list')])

    expect(results.map(({ isError }) => isError)).toEqual([false, false])
    const refreshes = cli.fetchMock.mock.calls.map((_, i) => cli.request(i)).filter(({ url }) => url.endsWith('/refresh'))
    expect(refreshes.map(({ body }) => body)).toEqual([{ refreshToken: refreshToken(1), attemptId: expect.any(String) }])
  })

  it('更新できなければ、その理由を返す', async () => {
    const cli = await browserLoginCli()
    const { call } = await connect(cli)
    cli.fetchMock.mockImplementation(async (input) =>
      jsonResponse({ code: String(input).endsWith('/refresh') ? 'TOKEN_REUSED' : 'TOKEN_EXPIRED' }, 401),
    )
    const { isError, texts } = await call('seiton_team_list')
    expect(isError).toBe(true)
    expect(texts.join()).toContain('TOKEN_REUSED')
    expect(texts.join()).not.toMatch(/seiton_[ar]t_/)
  })

  it('再ログインしていなければ、やり直さずにエラーを返す', async () => {
    const cli = await loggedInCli()
    const { call } = await connect(cli)
    cli.fetchMock.mockResolvedValue(jsonResponse({ code: 'TOKEN_EXPIRED' }, 401))

    expect(await call('seiton_team_list')).toMatchObject({ isError: true, body: { error: { code: 'TOKEN_EXPIRED' } } })
    expect(cli.fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe('seiton mcp', () => {
  it('新しい仕様で接続を試したあと、従来の方式に切り替えられる', async () => {
    const [client, server] = InMemoryTransport.createLinkedPair()
    const handle = serveStdio(await createServerFactory(createTestCli(loggedInEnv)), { transport: server })
    const responses = new Map<unknown, unknown>()
    client.onmessage = (message) => {
      if ('id' in message) responses.set(message.id, message)
    }
    await client.start()
    const request = async (id: number, method: string, params: Record<string, unknown>) => {
      await client.send({ jsonrpc: '2.0', id, method, params })
      await vi.waitFor(() => expect(responses.has(id)).toBe(true))
      return responses.get(id)
    }
    const clientInfo = { name: 'test', version: '1.0.0' }

    await request(1, 'server/discover', {
      _meta: {
        'io.modelcontextprotocol/protocolVersion': '2026-07-28',
        'io.modelcontextprotocol/clientInfo': clientInfo,
        'io.modelcontextprotocol/clientCapabilities': {},
      },
    })
    expect(
      await request(2, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo }),
    ).toMatchObject({ result: { protocolVersion: '2025-11-25' } })
    expect(await request(3, 'tools/list', {})).toMatchObject({ result: { tools: expect.any(Array) } })
    await handle.close()
  })

  it('ログインしていなければ起動しない', async () => {
    const { exitCode, stderr } = await createTestCli().run('mcp')
    expect(exitCode).toBe(2)
    expect(stderr).toContain('seiton auth login')
  })

  it('--dry-run は受け付けない', async () => {
    const cli = createTestCli(loggedInEnv)
    expect((await cli.run('mcp', '--dry-run')).exitCode).toBe(2)
    expect(cli.fetchMock).not.toHaveBeenCalled()
  })
})
