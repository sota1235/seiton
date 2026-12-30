import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, test, type Page } from '@playwright/test'
import { E2E_ADMIN_USER, E2E_BASE_URL, E2E_ORG } from './env'
import { createCredential, createServiceFixture, uniqueName } from './helpers'

// apps/cli を実際のサーバーに対して実行し、API と CLI の食い違いを検知する

const CLI_DIR = path.resolve(process.cwd(), '../cli')
const TSX = createRequire(path.join(CLI_DIR, 'package.json')).resolve('tsx/cli')

function startCli(configDir: string, ...argv: string[]) {
  return startCliWithEnv({}, configDir, ...argv)
}

function startCliWithEnv(env: Record<string, string>, configDir: string, ...argv: string[]) {
  const child = spawn(process.execPath, [TSX, path.join(CLI_DIR, 'src/index.ts'), ...argv], {
    // `leak import` はカレントディレクトリの Git リポジトリを読む
    cwd: configDir,
    env: { PATH: process.env.PATH, NODE_ENV: 'test', SEITON_CONFIG_DIR: configDir, SEITON_BASE_URL: E2E_BASE_URL, ...env },
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const output = { stdout: '', stderr: '' }
  child.stdout.on('data', (chunk) => (output.stdout += String(chunk)))
  child.stderr.on('data', (chunk) => (output.stderr += String(chunk)))
  const finished = new Promise<{ exitCode: number | null; stdout: string; stderr: string }>((resolve) => {
    child.on('close', (exitCode) => resolve({ exitCode, ...output }))
  })
  return { child, output, finished }
}

test.describe('seiton CLI', () => {
  let configDir: string
  let tokenName: string

  test.beforeEach(async () => {
    configDir = await mkdtemp(path.join(tmpdir(), 'seiton-cli-e2e-'))
    tokenName = uniqueName('cli')
  })

  // 途中で失敗しても有効なトークンを残さない（残ると上限に達し、以後の発行が失敗する）
  test.afterEach(async ({ request }) => {
    await rm(configDir, { recursive: true, force: true })
    const res = await request.get('/api/settings/api-tokens')
    const { tokens } = (await res.json()) as { tokens: { id: string; name: string }[] }
    for (const token of tokens.filter((t) => t.name === tokenName)) {
      await request.delete(`/api/settings/api-tokens/${token.id}`)
    }
  })

  test('アクセストークンが切れても自動で更新し、ログアウトすると失効する', async ({ page, request }) => {
    await loginAndApprove(page, '読み取りのみ')
    const file = path.join(configDir, 'credentials.json')
    const readLogin = async () => {
      const { tokens } = JSON.parse(await readFile(file, 'utf8')) as { tokens: { default: string } }
      return JSON.parse(tokens.default) as { accessToken: string; accessExpiresAt: number }
    }
    const before = await readLogin()
    await writeFile(file, JSON.stringify({ tokens: { default: JSON.stringify({ ...before, accessExpiresAt: 0 }) } }))

    // 同時に実行しても、盗難と間違えられずにどれも成功する
    const results = await Promise.all([run('whoami'), run('whoami'), run('whoami')])
    expect(results.map(({ exitCode, stderr }) => [exitCode, stderr])).toEqual([[0, ''], [0, ''], [0, '']])
    expect((await readLogin()).accessToken).not.toBe(before.accessToken)

    expect(await runJson('auth', 'logout')).toEqual({ loggedOut: true, revoked: true })
    const { tokens } = (await (await request.get('/api/settings/api-tokens')).json()) as {
      tokens: { name: string; revokedAt: string | null }[]
    }
    expect(tokens.find(({ name }) => name === tokenName)?.revokedAt).toBeTruthy()
  })

  async function loginAndApprove(page: Page, scope: '読み取りのみ' | '読み取りと書き込み') {
    // テスト用サーバーは IAP の設定を案内するが、実際には IAP がないため使わない
    const login = startCli(configDir, 'auth', 'login', '--no-browser', '--storage', 'file', '--proxy-auth', 'none')
    try {
      await expect.poll(() => login.output.stderr).toContain('/cli/authorize?')
      await page.goto(/https?:\/\/\S+\/cli\/authorize\?\S+/.exec(login.output.stderr)![0])
      await page.getByLabel('名前').fill(tokenName)
      await page.getByLabel('スコープ').selectOption({ label: scope })
      await page.getByRole('button', { name: '承認' }).click()
      await expect(page.getByText('承認を受け付けました')).toBeVisible()

      const result = await login.finished
      expect(result.exitCode, result.stderr).toBe(0)
      return JSON.parse(result.stdout) as unknown
    } finally {
      login.child.kill()
    }
  }

  const run = (...argv: string[]) => startCli(configDir, ...argv).finished

  /** 成功するはずのコマンドを実行し、出力の JSON を返す */
  async function runJson<T>(...argv: string[]): Promise<T> {
    const result = await run(...argv)
    expect(result.exitCode, `${argv.join(' ')}: ${result.stderr}`).toBe(0)
    return JSON.parse(result.stdout) as T
  }

  test('ブラウザで承認してログインし、参照系のコマンドを実行できる', async ({ page, request }) => {
    const service = await createServiceFixture(request)
    expect(await loginAndApprove(page, '読み取りのみ')).toMatchObject({
      user: { email: E2E_ADMIN_USER.email },
      organization: { name: E2E_ORG.name },
      token: { name: tokenName, scope: 'read' },
    })

    const services = await run('service', 'list')
    expect(services.exitCode, services.stderr).toBe(0)
    expect(JSON.parse(services.stdout).services).toContainEqual(expect.objectContaining({ id: service.serviceId }))

    // 表の列は一覧のキーに依存するため、すべての一覧で表を作れることを確かめる
    const lists = ['credential', 'location', 'note', 'task', 'service', 'team', 'user', 'integration']
    const results = await Promise.all(lists.map((resource) => run(resource, 'list', '--format', 'table')))
    for (const [i, result] of results.entries()) {
      expect(result.exitCode, `${lists[i]}: ${result.stderr}`).toBe(0)
      expect(result.stdout, lists[i]).toMatch(/^(\(no results\)|[A-Z]+( [A-Z]+)*( {2,}|$))/)
    }

    const missing = await run('credential', 'get', 'does-not-exist')
    expect(missing.exitCode).toBe(5)
    expect(JSON.parse(missing.stderr).error.code).toBe('NOT_FOUND')

    // 読み取りのみのトークンでは変更できない
    const denied = await run('note', 'create', '--title', uniqueName('denied'))
    expect(denied.exitCode).toBe(4)
    expect(JSON.parse(denied.stderr).error.code).toBe('TOKEN_SCOPE')
  })

  test('発行したキーを登録して設置先と紐付け、アーカイブまでできる', async ({ page, request }) => {
    // CLI のプロセスを 20 回以上起動するため、既定の 30 秒では余裕がない
    test.setTimeout(120_000)
    type Entity = { id: string }
    const service = await createServiceFixture(request)
    await loginAndApprove(page, '読み取りと書き込み')

    // 同じキーを 2 回登録しても増えない
    const create = [
      ...['credential', 'create', '--service', service.serviceId, '--key-type', service.keyTypeId],
      ...['--hint', 'ab12', '--purpose', 'e2e', '--permissions', 'read only', '--if-not-exists'],
    ]
    const first = await runJson<{ credential: Entity; created: boolean }>(...create)
    expect(first.created).toBe(true)
    const id = first.credential.id
    const second = await runJson<{ credential: Entity; created: boolean }>(...create)
    expect(second).toMatchObject({ created: false, credential: { id } })

    const locationOptions = ['--service', service.serviceId, '--type', service.locationTypeId]
    const { location } = await runJson<{ location: Entity }>(
      ...['location', 'create', '--identifier', uniqueName('loc'), ...locationOptions],
    )
    const link = ['--credential', id, '--location', location.id]
    await runJson('link', 'create', ...link)
    await runJson('credential', 'add-location', id, '--identifier', uniqueName('loc'), ...locationOptions)
    const listed = await runJson<{ items: { id: string; locationCount: number }[] }>(
      ...['credential', 'list', '--service', service.serviceId],
    )
    expect(listed.items).toEqual([expect.objectContaining({ id, locationCount: 2 })])

    const { note } = await runJson<{ note: Entity }>('note', 'create', '--title', uniqueName('note'))
    await runJson('note', 'credentials', 'add', note.id, '--credential', id)
    await runJson('note', 'credentials', 'remove', note.id, '--credential', id, '--yes')
    await runJson('note', 'update', note.id, '--description', 'done')
    await runJson('note', 'archive', note.id, '--yes')
    await runJson('note', 'restore', note.id)

    await runJson('credential', 'admins', 'remove', id, '--user', E2E_ADMIN_USER.id, '--yes')
    await runJson('credential', 'admins', 'add', id, '--user', E2E_ADMIN_USER.id)
    await runJson('credential', 'update', id, '--last-rotated-at', 'now', '--rotation-days', '90', '--name', 'cli')
    await runJson('credential', 'plan-revoke', id, '--note', 'unused', '--yes')
    await runJson('credential', 'plan-revoke', id, '--clear', '--yes')
    await runJson('link', 'delete', ...link, '--yes')
    await runJson('location', 'update', location.id, '--note', 'moved')
    await runJson('location', 'archive', location.id, '--yes')
    await runJson('location', 'restore', location.id)
    await runJson('credential', 'archive', id, '--yes')
    await runJson('credential', 'restore', id)

    const { credential } = await runJson<{ credential: Record<string, unknown> }>('credential', 'get', id)
    expect(credential).toMatchObject({
      name: 'cli',
      status: 'active',
      identifierHint: 'ab12',
      rotationPeriodDays: 90,
      permissions: { source: 'manual', freeText: 'read only' },
    })

    // 変更履歴から、どのトークンで行った操作かが分かる
    const { logs } = await runJson<{ logs: { apiTokenName: string | null }[] }>('credential', 'history', id)
    expect(logs[0]?.apiTokenName).toBe(tokenName)
  })

  test('MCP サーバーとして起動し、トークンのスコープに合うツールを実行できる', async ({ page, request }) => {
    const service = await createServiceFixture(request)
    await loginAndApprove(page, '読み取りと書き込み')

    const mcp = startCli(configDir, 'mcp')
    let nextId = 0
    /** 1 行 1 メッセージの JSON-RPC で送り、同じ id の応答を待つ */
    async function send<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
      const id = ++nextId
      mcp.child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`)
      const find = () =>
        mcp.output.stdout
          .split('\n')
          .slice(0, -1)
          .map((line) => JSON.parse(line) as { id?: number; result: T })
          .find((message) => message.id === id)
      await expect.poll(() => find() !== undefined, { message: mcp.output.stderr }).toBe(true)
      return find()!.result
    }
    async function call<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      type Result = { content: { text: string }[]; isError?: boolean }
      const { content, isError } = await send<Result>('tools/call', { name, arguments: args })
      expect(isError ?? false, content[0]?.text).toBe(false)
      return JSON.parse(content[0]!.text) as T
    }

    try {
      await send('initialize', {
        protocolVersion: '2025-11-25',
        capabilities: {},
        clientInfo: { name: 'e2e', version: '1.0.0' },
      })
      const { tools } = await send<{ tools: { name: string }[] }>('tools/list')
      expect(tools.map(({ name }) => name)).toContain('seiton_credential_create')

      const { credential } = await call<{ credential: { id: string } }>('seiton_credential_create', {
        service: service.serviceId,
        'key-type': service.keyTypeId,
        hint: 'ab12',
      })
      const { note } = await call<{ note: { id: string } }>('seiton_note_create', {
        title: uniqueName('mcp'),
        body: '# 本文\n2 行目',
        credential: [credential.id],
      })
      expect(await call('seiton_note_get', { id: note.id })).toMatchObject({ note: { body: '# 本文\n2 行目' } })
      await call('seiton_credential_archive', { id: credential.id })
      expect(await call('seiton_credential_get', { id: credential.id })).toMatchObject({
        credential: { status: 'archived' },
      })

      // エージェントが接続を閉じたら、プロセスを残さない
      mcp.child.stdin.end()
      expect((await mcp.finished).exitCode).toBe(0)
    } finally {
      mcp.child.kill()
    }
  })

  test('gitleaks と TruffleHog のレポートから、漏洩したキーの場所を取り込める', async ({ page, request }) => {
    const service = await createServiceFixture(request)
    const newKeyId = () => `AKIA${randomBytes(8).toString('hex').toUpperCase()}`
    const [known, unknown] = [newKeyId(), newKeyId()]
    await createCredential(request, service, { identifierHint: known })
    await loginAndApprove(page, '読み取りと書き込み')

    const git = (...args: string[]) =>
      execFileSync('git', ['-c', 'user.name=e2e', '-c', 'user.email=e2e@example.com', '-c', 'commit.gpgsign=false', ...args], {
        cwd: configDir,
        encoding: 'utf8',
      }).trim()
    git('init', '-q')
    await writeFile(path.join(configDir, 'app.env'), `A=${known}\nB=${unknown}\n`)
    git('add', 'app.env')
    git('commit', '-q', '-m', 'add')
    const Commit = git('rev-parse', 'HEAD')
    const report = [1, 2].map((line) => ({
      RuleID: 'aws-access-token', File: 'app.env', StartLine: line, EndLine: line, Commit, Secret: 'REDACTED',
    }))
    await writeFile(path.join(configDir, 'report.json'), JSON.stringify(report))

    const command = ['leak', 'import', 'report.json', '--repository', `e2e/${uniqueName('repo')}`]
    const keys = { inInventory: 1, notInInventory: 1 }
    expect(await runJson(...command)).toMatchObject({ created: 2, updated: 0, keys })
    // 送り直しても増えない
    expect(await runJson(...command)).toMatchObject({ created: 0, updated: 2, keys })

    // 別のツールで見つけても、同じ場所は重複しない
    const trufflehogReport = [known, unknown].map((Redacted, index) =>
      JSON.stringify({
        SourceMetadata: { Data: { Git: { commit: Commit, file: 'app.env', line: index + 1 } } },
        DetectorName: 'AWS', Redacted, ExtraData: null,
      }),
    )
    await writeFile(path.join(configDir, 'report.jsonl'), trufflehogReport.join('\n'))
    expect(await runJson('leak', 'import', 'report.jsonl', ...command.slice(3))).toMatchObject({ created: 0, updated: 2, keys })

    // CI では、取り込みだけができるトークンを環境変数で渡す
    await page.goto('/settings/api-tokens')
    const section = page.getByTestId('api-tokens-section')
    await section.getByRole('button', { name: 'トークンを発行' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('名前').fill(tokenName)
    await dialog.getByLabel('スコープ').selectOption({ label: '漏洩したキーの取り込みのみ' })
    await dialog.getByRole('button', { name: '発行する' }).click()
    const env = { SEITON_TOKEN: await dialog.getByTestId('api-token-value').innerText() }

    const imported = await startCliWithEnv(env, configDir, ...command).finished
    expect(imported.exitCode, imported.stderr).toBe(0)
    // キーが台帳にあるかどうかは返さない
    expect(JSON.parse(imported.stdout)).toEqual({ created: 0, updated: 2, skipped: [], unsupportedRules: {} })
    for (const denied of [['whoami'], ['credential', 'list']]) {
      const { exitCode, stderr } = await startCliWithEnv(env, configDir, ...denied).finished
      expect(exitCode).toBe(4)
      expect(JSON.parse(stderr).error.code).toBe('TOKEN_SCOPE')
    }
  })

  test('取り込み専用のスコープでは CLI のログインを承認できない', async ({ request }) => {
    const res = await request.post('/api/cli/auth/authorize', {
      data: { name: tokenName, scope: 'leak_import', expiresInDays: 30, codeChallenge: 'a'.repeat(43) },
    })
    expect(res.status()).toBe(400)
    // スコープのほかに誤りがないことを確かめる
    const valid = await request.post('/api/cli/auth/authorize', {
      data: { name: tokenName, scope: 'read', expiresInDays: 30, codeChallenge: 'a'.repeat(43) },
    })
    expect(valid.status()).toBe(201)
  })
})
