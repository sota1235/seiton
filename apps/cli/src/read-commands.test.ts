import { describe, expect, it, vi } from 'vitest'
import { BASE_URL, createTestCli, jsonResponse, loggedInEnv, ME, TOKEN } from './test-helpers'

describe('参照系コマンドのリクエスト', () => {
  it.each([
    ['whoami', '/api/me'],
    ['credential list', '/api/inventory/credentials'],
    [
      'credential list --status all --service svc-1 --search a&b --order asc',
      '/api/inventory/credentials?status=all&serviceId=svc-1&search=a%26b&order=asc',
    ],
    ['credential list --page 2 --limit 50', '/api/inventory/credentials?page=2&limit=50'],
    ['location list --page 2 --limit 50', '/api/inventory/locations?page=2&limit=50'],
    ['credential get c-1', '/api/inventory/credentials/c-1'],
    ['credential history c-1 --page 2 --limit 50', '/api/inventory/credentials/c-1/history?page=2&limit=50'],
    [
      'location list --link-status unlinked --sort identifier',
      '/api/inventory/locations?linkStatus=unlinked&sort=identifier',
    ],
    ['location get l-1', '/api/inventory/l-1'],
    ['location history l-1', '/api/inventory/l-1/history'],
    ['note list --search key --team t-1 --per-page 5', '/api/notes?q=key&teamId=t-1&perPage=5'],
    ['note get n-1', '/api/notes/n-1'],
    ['note history n-1', '/api/notes/n-1/history'],
    ['task list --type unlinked --my-task --page 2 --limit 100', '/api/tasks?type=unlinked&myTask=true&page=2&limit=100'],
    ['service list', '/api/settings/services'],
    ['team list', '/api/teams'],
    ['user list', '/api/users'],
    ['integration list', '/api/integrations'],
    ['integration scan-logs i-1 --limit 5 --cursor abc', '/api/integrations/i-1/scan-logs?limit=5&cursor=abc'],
    ['integration scan-log i-1 s-1', '/api/integrations/i-1/scan-logs/s-1'],
  ])('%s', async (command, path) => {
    const cli = createTestCli(loggedInEnv)
    cli.fetchMock.mockResolvedValue(jsonResponse({ ok: true }))

    const { exitCode, stdout } = await cli.run(...command.split(' '))

    expect(exitCode).toBe(0)
    expect(JSON.parse(stdout)).toEqual({ ok: true })
    const request = cli.request()
    expect(request.url).toBe(`${BASE_URL}${path}`)
    expect(request.method).toBe('GET')
    expect(request.headers.get('authorization')).toBe(`Bearer ${TOKEN}`)
    expect(request.headers.get('proxy-authorization')).toBeNull()
  })

  it.each(['..', 'a/b', '', 'a?b'])('ID として不正な値 "%s" は送らない', async (id) => {
    const cli = createTestCli(loggedInEnv)
    expect((await cli.run('credential', 'get', id)).exitCode).toBe(2)
    expect(cli.fetchMock).not.toHaveBeenCalled()
  })
})

it.each(['get', 'history'])('location %s は別の API に当たる ID を送らない', async (verb) => {
  const cli = createTestCli(loggedInEnv)
  expect((await cli.run('location', verb, 'credentials')).exitCode).toBe(2)
  expect(cli.fetchMock).not.toHaveBeenCalled()
})

describe('integration get', () => {
  const integrations = [{ id: 'i-1', type: 'github' }, { id: 'i-2', type: 'aws' }]

  it('一覧から一致する 1 件を返す', async () => {
    const cli = createTestCli(loggedInEnv)
    cli.fetchMock.mockResolvedValue(jsonResponse({ integrations }))
    const { stdout } = await cli.run('integration', 'get', 'i-2')
    expect(JSON.parse(stdout)).toEqual({ integration: { id: 'i-2', type: 'aws' } })
  })

  it('無ければ NOT_FOUND', async () => {
    const cli = createTestCli(loggedInEnv)
    cli.fetchMock.mockResolvedValue(jsonResponse({ integrations }))
    const { exitCode, stderr } = await cli.run('integration', 'get', 'i-3')
    expect(exitCode).toBe(5)
    expect(JSON.parse(stderr).error.code).toBe('NOT_FOUND')
  })
})

describe('出力形式', () => {
  const items = [
    { id: 't-1', name: '開発', description: null },
    { id: 't-22', name: 'SRE', description: 'on\u001b[31mcall\nteam' },
  ]

  it('table は列をそろえ、制御文字を取り除く', async () => {
    const cli = createTestCli(loggedInEnv)
    cli.fetchMock.mockResolvedValue(jsonResponse({ items }))
    const { stdout } = await cli.run('team', 'list', '--format', 'table')
    expect(stdout).toBe(
      ['ID    NAME  DESCRIPTION', 't-1   開発  -', 't-22  SRE   on [31mcall team'].join('\n'),
    )
  })

  it('端末では table が既定になる', async () => {
    const cli = createTestCli(loggedInEnv)
    cli.deps.isTTY = true
    cli.fetchMock.mockResolvedValue(jsonResponse({ items: [] }))
    expect((await cli.run('team', 'list')).stdout).toBe('(no results)')
  })

  it('ndjson は 1 行に 1 件出す', async () => {
    const cli = createTestCli(loggedInEnv)
    cli.fetchMock.mockResolvedValue(jsonResponse({ items }))
    const { stdout } = await cli.run('team', 'list', '--format', 'ndjson')
    expect(stdout.split('\n').map((line) => JSON.parse(line))).toEqual(items)
  })

  it('空の一覧の ndjson は何も出さない', async () => {
    const cli = createTestCli(loggedInEnv)
    cli.deps.stdout = vi.fn()
    cli.fetchMock.mockResolvedValue(jsonResponse({ items: [] }))
    await cli.run('team', 'list', '--format', 'ndjson')
    expect(cli.deps.stdout).not.toHaveBeenCalled()
  })

  it.each(['json', 'ndjson', 'table'])('%s は端末を操作する文字をそのまま出さない', async (format) => {
    const control = '\u001b\u009b\u007f\u202e\u{e0001}'
    const body = { [`key${control}`]: `value${control}` }
    const cli = createTestCli(loggedInEnv)
    cli.fetchMock.mockResolvedValue(jsonResponse(body))
    const { stdout } = await cli.run('whoami', '--format', format)
    expect(stdout).not.toMatch(/[^\P{Cc}\n]|\p{Cf}/u)
    if (format !== 'table') expect(JSON.parse(stdout)).toEqual(body)
  })

  it.each([
    ['note list', { notes: [], total: 45, page: 1, perPage: 20 }, 'Page 1 of 3. Use --page 2 for more.'],
    ['note list', { notes: [], total: 45, page: 3, perPage: 20 }, ''],
    ['task list', { tasks: [], pagination: { page: 1, totalPages: 2 } }, 'Page 1 of 2. Use --page 2 for more.'],
    ['credential history c-1', { logs: [], pagination: { page: 1, totalPages: 2 } }, 'Page 1 of 2. Use --page 2 for more.'],
    ['integration scan-logs i-1', { items: [], nextCursor: 'abc' }, 'More results are available. Use --cursor abc'],
    ['integration scan-logs i-1', { items: [], nextCursor: null }, ''],
    ['location list', { items: [], pagination: { page: 1, totalPages: 2 } }, 'Page 1 of 2. Use --page 2 for more.'],
    ['credential list', { items: [], hasMore: true }, 'Not all results are shown. Narrow them down with filters such as --search.'],
    ['credential list', { items: [], hasMore: false }, ''],
    ['team list', { items: [] }, ''],
  ])('表では続きがあることを stderr で知らせる: %s', async (command, body, hint) => {
    const cli = createTestCli(loggedInEnv)
    cli.fetchMock.mockResolvedValue(jsonResponse(body))
    expect((await cli.run(...command.split(' '), '--format', 'table')).stderr).toBe(hint)
  })

  it('--quiet は stdout に何も出さない', async () => {
    const cli = createTestCli(loggedInEnv)
    cli.fetchMock.mockResolvedValue(jsonResponse(ME))
    expect(await cli.run('whoami', '--quiet')).toEqual({ exitCode: 0, stdout: '', stderr: '' })
  })

  it('--verbose の出力にトークンを含めない', async () => {
    const cli = createTestCli(loggedInEnv)
    cli.fetchMock.mockResolvedValue(jsonResponse(ME))
    const { stderr } = await cli.run('whoami', '--verbose')
    expect(stderr).toContain(`GET ${BASE_URL}/api/me -> 200`)
    expect(stderr).not.toContain('seiton_pat_')
  })
})
