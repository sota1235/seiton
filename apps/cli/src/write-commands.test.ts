import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BASE_URL, createTestCli, jsonResponse, loggedInEnv, rateLimited, skipSleep } from './test-helpers'

const C = '/api/inventory/credentials'

describe('登録・更新系コマンドのリクエスト', () => {
  it.each<[string, string, string, unknown]>([
    [
      'credential create --service s --key-type k --hint ab12 --permissions read --rotation-days 90 --admin u1 --admin u2',
      'POST',
      C,
      {
        serviceId: 's',
        keyTypeId: 'k',
        identifierHint: 'ab12',
        permissions: { source: 'manual', freeText: 'read' },
        rotationPeriodDays: 90,
        adminUserIds: ['u1', 'u2'],
      },
    ],
    ['credential update c --owner-team none --sensitivity high', 'PATCH', `${C}/c`, { ownerTeamId: null, sensitivityLevel: 'high' }],
    ['credential update c --last-rotated-at 2026-12-01', 'PATCH', `${C}/c`, { lastRotatedAt: '2026-12-01T00:00:00.000Z' }],
    ['credential archive c --yes', 'DELETE', `${C}/c`, undefined],
    ['credential restore c', 'POST', `${C}/c/restore`, undefined],
    ['credential plan-revoke c --note unused --yes', 'POST', `${C}/c/planned-action`, { plannedAction: 'revoke', note: 'unused' }],
    ['credential plan-revoke c --clear --yes', 'POST', `${C}/c/planned-action`, { plannedAction: null }],
    [
      'credential add-location c --identifier here --service s --type t --note n',
      'POST',
      `${C}/c/manual-locations`,
      { identifier: 'here', serviceId: 's', typeId: 't', note: 'n' },
    ],
    ['credential admins add c --user u', 'POST', `${C}/c/admins`, { userId: 'u' }],
    ['credential admins remove c --user u --yes', 'DELETE', `${C}/c/admins`, { userId: 'u' }],
    [
      'location create --identifier here --service s --type t',
      'POST',
      '/api/inventory/locations',
      { identifier: 'here', serviceId: 's', typeId: 't' },
    ],
    ['location update l --note n', 'PATCH', '/api/inventory/locations/l', { note: 'n' }],
    ['location archive l --yes', 'DELETE', '/api/inventory/locations/l', undefined],
    ['location restore l', 'POST', '/api/inventory/locations/l/restore', undefined],
    ['link create --credential c --location l', 'POST', `${C}/c/links`, { locationId: 'l' }],
    ['link delete --credential c --location l --yes', 'DELETE', `${C}/c/links`, { locationId: 'l' }],
    ['note create --title t --credential c1 --credential c2', 'POST', '/api/notes', { title: 't', credentialIds: ['c1', 'c2'] }],
    ['note archive n --yes', 'PATCH', '/api/notes/n', { status: 'archived' }],
    ['note restore n', 'PATCH', '/api/notes/n', { status: 'active' }],
    ['note credentials add n --credential c1 --credential c2', 'POST', '/api/notes/n/credentials', { credentialIds: ['c1', 'c2'] }],
    ['note credentials remove n --credential c --yes', 'DELETE', '/api/notes/n/credentials/c', undefined],
    ['integration scan i', 'POST', '/api/integrations/i/scan', undefined],
  ])('%s', async (command, method, apiPath, body) => {
    const cli = createTestCli(loggedInEnv)
    cli.fetchMock.mockImplementation(async () => jsonResponse({ ok: true }))

    // --dry-run は通信せず、実際に送るものと同じ内容を出す
    const dryRun = await cli.run(...command.split(' '), '--dry-run')
    expect(cli.fetchMock).not.toHaveBeenCalled()
    expect(JSON.parse(dryRun.stdout)).toEqual({ method, path: apiPath, query: {}, ...(body ? { body } : {}) })

    const { exitCode } = await cli.run(...command.split(' '))
    expect(exitCode).toBe(0)
    expect(cli.request()).toMatchObject({ method, url: `${BASE_URL}${apiPath}` })
    expect(cli.request().body).toEqual(body)
  })
})

describe('実行前の検査', () => {
  it.each([
    ['--yes の無い破壊的操作', 'credential archive c'],
    ['--yes の無い破壊的操作', 'location archive l'],
    ['--yes の無い破壊的操作', 'link delete --credential c --location l'],
    ['--yes の無い破壊的操作', 'credential plan-revoke c'],
    ['--yes の無い破壊的操作', 'note archive n'],
    ['--yes の無い破壊的操作', 'note credentials remove n --credential c'],
    ['--yes の無い破壊的操作', 'credential admins remove c --user u'],
    ['変更する項目が無い', 'credential update c'],
    ['必須の項目が無い', 'credential create --service s'],
    ['整数でない', 'credential update c --rotation-days 1.5'],
    ['日付でない', 'credential update c --last-rotated-at yesterday'],
    ['存在しない日付', 'credential update c --last-rotated-at 2026-13-01'],
    ['存在しない日付', 'credential update c --last-rotated-at 2026-02-30'],
    ['1 つしか指定できない', 'note credentials remove n --credential c1 --credential c2 --yes'],
    ['--wait が無い', 'integration scan i --timeout 10'],
    ['待ち時間が 0', 'integration scan i --wait --timeout 0'],
    ['通常のファイルでない', 'note update n --body-file /dev/zero'],
    ['同時に使えない', 'credential plan-revoke c --clear --note n --yes'],
    ['ID が不正', 'link create --credential ../x --location l'],
    ['--hint が無い', 'credential create --service s --key-type k --if-not-exists'],
    ['読めないファイル', 'note update n --body-file /nonexistent'],
    ['認証コマンドの --dry-run', 'auth logout --dry-run'],
  ])('%s: %s', async (_reason, command) => {
    const cli = createTestCli(loggedInEnv)
    const { exitCode, stderr } = await cli.run(...command.split(' '))
    expect(exitCode).toBe(2)
    expect(JSON.parse(stderr).error.code).toBe('USAGE')
    expect(cli.fetchMock).not.toHaveBeenCalled()
  })

  it.each(['ghp_0123456789', 'sk-ant-api03-x', 'AKIAIOSFODNN7EXAMPLE', 'x'.repeat(21)])(
    'キーの値らしい --hint は、値を出力せずに拒否する',
    async (hint) => {
      const cli = createTestCli(loggedInEnv)
      const result = await cli.run('credential', 'create', '--service', 's', '--key-type', 'k', '--hint', hint, '--dry-run')
      expect(result.exitCode).toBe(2)
      expect(result.stdout + result.stderr).not.toContain(hint)
    },
  )
})

it.each([
  ['位置引数', ['credential', 'create', 'ghp_SECRET']],
  ['存在しないフラグ', ['credential', 'create', '--hinty=ghp_SECRET']],
  ['選択肢', ['credential', 'create', '--sensitivity', "ghp_'SECRET"]],
  ['ID', ['credential', 'get', 'ghp.SECRET']],
  ['前に空白のある --hint', ['credential', 'create', '--service', 's', '--key-type', 'k', '--hint', ' ghp_SECRET']],
])('誤った位置に渡した値をエラーに出さない: %s', async (_place, argv) => {
  const cli = createTestCli(loggedInEnv)
  const { exitCode, stdout, stderr } = await cli.run(...argv)
  expect(exitCode).toBe(2)
  expect(stdout + stderr).not.toContain('SECRET')
})

describe('note の本文', () => {
  it('ファイルと標準入力から読む', async () => {
    const cli = createTestCli(loggedInEnv)
    const file = path.join(cli.configDir, 'note.md')
    writeFileSync(file, '# from file\n')
    cli.deps.readStdin = async () => '# from stdin\n'
    const body = async (source: string) =>
      JSON.parse((await cli.run('note', 'update', 'n', '--body-file', source, '--dry-run')).stdout).body
    expect(await body(file)).toEqual({ body: '# from file\n' })
    expect(await body('-')).toEqual({ body: '# from stdin\n' })
  })
})

describe('credential create --if-not-exists', () => {
  const argv = ['credential', 'create', '--service', 's', '--key-type', 'k', '--hint', 'ab12', '--if-not-exists']
  const row = (id: string, keyType: string, identifierHint: string | null) => ({ id, keyType: { id: keyType }, identifierHint })

  it('一致するものがあれば作らずに返す', async () => {
    const cli = createTestCli(loggedInEnv)
    const match = row('c2', 'k', 'ab12')
    cli.fetchMock.mockResolvedValue(jsonResponse({ items: [row('c1', 'other', 'ab12'), match] }))
    const { stdout } = await cli.run(...argv)
    expect(JSON.parse(stdout)).toEqual({ credential: match, created: false })
    expect(cli.request().url).toBe(`${BASE_URL}${C}?status=active&serviceId=s&identifierHint=ab12`)
    expect(cli.fetchMock).toHaveBeenCalledTimes(1)
  })

  it('末尾を返さないサーバーでは、重複を作らずにエラーにする', async () => {
    const cli = createTestCli(loggedInEnv)
    cli.fetchMock.mockResolvedValue(jsonResponse({ items: [{ id: 'c1', keyType: { id: 'k' } }] }))
    expect((await cli.run(...argv)).exitCode).toBe(1)
    expect(cli.fetchMock).toHaveBeenCalledTimes(1)
  })

  it('一致するものが無ければ作る', async () => {
    const cli = createTestCli(loggedInEnv)
    cli.fetchMock
      .mockResolvedValueOnce(jsonResponse({ items: [row('c1', 'other', 'ab12'), row('c2', 'k', null)] }))
      .mockResolvedValueOnce(jsonResponse({ credential: { id: 'new' } }, 201))
    const { stdout } = await cli.run(...argv)
    expect(JSON.parse(stdout)).toEqual({ credential: { id: 'new' }, created: true })
    expect(cli.request(1)).toMatchObject({ method: 'POST', body: { serviceId: 's', keyTypeId: 'k', identifierHint: 'ab12' } })
  })
})

describe('integration scan --wait', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  async function scan(statuses: string[], ...options: string[]) {
    const cli = createTestCli(loggedInEnv)
    skipSleep(cli)
    cli.fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true, scanLogId: 'log-1' }, 202))
    for (const status of statuses) cli.fetchMock.mockResolvedValueOnce(jsonResponse({ id: 'log-1', status }))
    return { cli, ...(await cli.run('integration', 'scan', 'i', '--wait', ...options)) }
  }

  it('終わるまで待って結果を出す', async () => {
    const { cli, exitCode, stdout, stderr } = await scan(['queued', 'running', 'success'])
    expect(exitCode).toBe(0)
    expect(JSON.parse(stdout)).toEqual({ id: 'log-1', status: 'success' })
    expect(stderr).toContain('log-1')
    expect(cli.request(1).url).toBe(`${BASE_URL}/api/integrations/i/scan-logs/log-1`)
    expect(vi.mocked(cli.deps.sleep).mock.calls).toEqual([[5000], [5000], [5000]])
  })

  it('失敗したら、結果を出したうえで exit 1', async () => {
    const { exitCode, stdout, stderr } = await scan(['failed'])
    expect(exitCode).toBe(1)
    expect(JSON.parse(stdout).status).toBe('failed')
    expect(stderr).toContain('SCAN_FAILED')
  })

  it('時間内に終わらなければ exit 1', async () => {
    const { cli, exitCode, stderr } = await scan(['running', 'running'], '--timeout', '7')
    expect(vi.mocked(cli.deps.sleep).mock.calls).toEqual([[5000], [2000]])
    expect(exitCode).toBe(1)
    expect(stderr).toContain('TIMEOUT')
    expect(cli.fetchMock).toHaveBeenCalledTimes(3)
  })

  it('回数の上限に達していても、--timeout を超えて待たない', async () => {
    const cli = createTestCli(loggedInEnv)
    skipSleep(cli)
    cli.fetchMock.mockImplementation(async (_url, init) =>
      init?.method === 'POST' ? jsonResponse({ ok: true, scanLogId: 'log-1' }, 202) : rateLimited(4),
    )
    const startedAt = Date.now()
    const { exitCode, stderr } = await cli.run('integration', 'scan', 'i', '--wait', '--timeout', '20')
    expect(Date.now() - startedAt).toBe(20_000)
    expect(exitCode).toBe(1)
    expect(stderr).toContain('TIMEOUT')
  })
})

describe('schema / agent-guide', () => {
  it('全コマンドの引数を JSON Schema で出す', async () => {
    const cli = createTestCli()
    const { commands } = JSON.parse((await cli.run('schema')).stdout) as { commands: { command: string }[] }
    expect(commands.map(({ command }) => command)).toEqual(
      expect.arrayContaining(['whoami', 'credential create', 'note credentials add']),
    )

    const one = JSON.parse((await cli.run('schema', '--command', 'note credentials add')).stdout)
    expect(one.commands).toEqual([
      {
        command: 'note credentials add',
        description: 'Attach credentials to a note',
        method: 'POST',
        path: '/api/notes/:id/credentials',
        requiresYes: false,
        positionalArguments: ['id'],
        inputSchema: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            credential: { type: 'array', items: { type: 'string' }, description: 'credential id (repeatable)' },
          },
          required: ['id', 'credential'],
          additionalProperties: false,
        },
      },
    ])
    expect((await cli.run('schema', '--command', 'nope')).exitCode).toBe(2)
  })

  it('ガイドに書いたコマンドは、すべて実際に受け付けられる', async () => {
    const cli = createTestCli()
    const { stdout } = await cli.run('agent-guide')
    const examples = [...stdout.matchAll(/^seiton ((?:credential|location|link|service) .+)$|`seiton (credential .+?)`/gm)]
      .map((match) => (match[1] ?? match[2]!).replace(/#.*/, '').replaceAll('"..."', 'x').replace(/<\w+>/g, 'x').trim())
    expect(examples.length).toBeGreaterThanOrEqual(7)
    for (const example of examples) {
      const { exitCode, stderr } = await cli.run(...example.split(/\s+/), '--dry-run')
      expect(exitCode, `${example}: ${stderr}`).toBe(0)
    }
  })

  it('--skill は SKILL.md の形式で出す', async () => {
    const cli = createTestCli()
    expect((await cli.run('agent-guide', '--skill')).stdout).toMatch(/^---\nname: seiton\ndescription: .+\n---\n\n# seiton CLI/)
  })
})
