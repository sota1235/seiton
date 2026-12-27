import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  findCredentialDeadlines: vi.fn(),
  listSlackNotificationTargets: vi.fn(),
}))
vi.mock('@seiton/db', () => mocks)

import { buildDeadlineMessage, notifyDeadlines, resolveWebUrl } from './deadline-notification'

const item = (overrides = {}) => ({
  credentialId: 'cred-1',
  name: 'deploy',
  serviceName: 'Cloudflare',
  keyTypeName: 'Account API Token',
  deadline: new Date('2027-01-01T15:30:00Z'),
  ...overrides,
})
const empty = { total: 0, items: [] }
const deadlines = (overrides = {}) => ({ expired: empty, rotationDue: empty, expiringSoon: empty, ...overrides })
const WEB = 'https://seiton.example.com'

describe('buildDeadlineMessage', () => {
  it('対象がなければ null を返す', () => {
    expect(buildDeadlineMessage(deadlines(), WEB)).toBeNull()
  })

  it('件数のある種別だけを、日本時間の日付とリンク付きで載せる', () => {
    const message = buildDeadlineMessage(deadlines({ expiringSoon: { total: 12, items: [item()] } }), WEB)!
    const body = JSON.stringify(message.blocks)

    expect(message.text).toContain('期限が近い 12 件')
    expect(body).toContain('2027/01/02')
    expect(body).toContain(`<${WEB}/inventory/credentials/cred-1|deploy（Cloudflare / Account API Token）>`)
    expect(body).toContain('ほか 11 件')
    expect(body).not.toContain('有効期限切れ')
  })

  it('名前に含まれるメンションやリンクの記法を無効にする', () => {
    const message = buildDeadlineMessage(
      deadlines({ expired: { total: 1, items: [item({ name: '<!channel> a|b & c' })] } }),
      WEB,
    )!
    const body = JSON.stringify(message.blocks)

    expect(body).not.toContain('<!channel>')
    expect(body).toContain('&lt;!channel&gt; a¦b &amp; c')
  })

  it('Slack の文字数の上限を超える分は「ほか N 件」に回す', () => {
    const items = Array.from({ length: 10 }, () => item({ name: '&'.repeat(200) }))
    const message = buildDeadlineMessage(deadlines({ expired: { total: 10, items } }), WEB)!
    const text = (message.blocks[1]!['text'] as { text: string }).text

    expect(text.length).toBeLessThanOrEqual(3000)
    expect(text).toMatch(/ほか \d+ 件$/)
  })

  it('web の URL が分からなければリンクを付けない', () => {
    const body = JSON.stringify(buildDeadlineMessage(deadlines({ expired: { total: 1, items: [item()] } }), null))
    expect(body).toContain('deploy（Cloudflare / Account API Token）')
    expect(body).not.toContain('|')
  })
})

describe('resolveWebUrl', () => {
  it.each([
    ['https://seiton.example.com/api/auth', 'https://seiton.example.com'],
    ['http://localhost:3000', 'http://localhost:3000'],
    ['javascript:alert(1)', null],
    ['invalid', null],
    [undefined, null],
  ])('%s → %s', (value, expected) => {
    expect(resolveWebUrl(value)).toBe(expected)
  })
})

describe('notifyDeadlines', () => {
  const env = { SLACK_BOT_TOKEN: 'xoxb-test', SEITON_WEB_URL: WEB }
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.findCredentialDeadlines.mockResolvedValue(deadlines({ expired: { total: 1, items: [item()] } }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('トークンがなければ何も送らない', async () => {
    expect(await notifyDeadlines({})).toEqual({ sent: 0, empty: 0, failed: 0, skipped: true })
    expect(mocks.listSlackNotificationTargets).not.toHaveBeenCalled()
  })

  it('1 チャンネルの失敗で他のチャンネルへの通知を止めず、対象がない通知先には送らない', async () => {
    mocks.listSlackNotificationTargets.mockResolvedValue([
      { organizationId: 'org-1', team: null, channelIds: ['C1'] },
      { organizationId: 'org-1', team: { id: 'team-1', name: 'Platform' }, channelIds: ['C2', 'C3'] },
      { organizationId: 'org-2', team: null, channelIds: ['C4'] },
    ])
    mocks.findCredentialDeadlines.mockImplementation(async (organizationId: string) =>
      organizationId === 'org-2' ? deadlines() : deadlines({ expired: { total: 1, items: [item()] } }),
    )
    // Slack は失敗しても HTTP 200 を返す
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: false, error: 'not_in_channel' })))
      .mockImplementation(async () => new Response(JSON.stringify({ ok: true })))

    expect(await notifyDeadlines(env)).toEqual({ sent: 2, empty: 1, failed: 1, skipped: false })

    const bodies = fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string))
    expect(bodies.map((body) => body.channel)).toEqual(['C1', 'C2', 'C3'])
    expect(bodies[0].text).not.toContain('Platform')
    expect(bodies[1].text).toContain('（Platform）')
    expect(mocks.findCredentialDeadlines.mock.calls.map(([, scope]) => scope)).toEqual([
      { kind: 'unrouted', routedTeamIds: ['team-1'] },
      { kind: 'team', teamId: 'team-1' },
      { kind: 'unrouted', routedTeamIds: [] },
    ])
  })
})
