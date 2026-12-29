import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  findCredentialDeadlines: vi.fn(),
  listDeadlineDmRecipients: vi.fn(),
  listSlackNotificationTargets: vi.fn(),
}))
vi.mock('@seiton/db', () => mocks)

import { buildDeadlineMessage, dmDigest, notifyDeadlines, resolveWebUrl } from './deadline-notification'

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

describe('dmDigest', () => {
  it.each([
    ['月曜 9:00', '2027-01-04T00:00:00Z'],
    ['月曜に日付が変わった直後（UTC では日曜）', '2027-01-03T15:00:00Z'],
  ])('%s は、すべてを載せる', (_, now) => {
    expect(dmDigest(new Date(now)).period).toBeUndefined()
  })

  it.each([
    ['火曜 9:00', '2027-01-05T00:00:00Z'],
    ['火曜 0:00（UTC では月曜）', '2027-01-04T15:00:00Z'],
    ['火曜 23:59', '2027-01-05T14:59:00Z'],
  ])('%s は、日本時間でその日が期限のものだけにする', (_, now) => {
    expect(dmDigest(new Date(now)).period).toEqual({
      from: new Date('2027-01-04T15:00:00Z'),
      to: new Date('2027-01-05T15:00:00Z'),
    })
  })
})

describe('notifyDeadlines', () => {
  const noDm = { sent: 0, empty: 0, failed: 0, noSlackAccount: 0 }
  const env = { SLACK_BOT_TOKEN: 'xoxb-test', SEITON_WEB_URL: WEB }
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.listDeadlineDmRecipients.mockResolvedValue([])
    mocks.listSlackNotificationTargets.mockResolvedValue([])
    mocks.findCredentialDeadlines.mockResolvedValue(deadlines({ expired: { total: 1, items: [item()] } }))
  })
  afterEach(() => vi.unstubAllGlobals())

  it('トークンがなければ何も送らない', async () => {
    expect(await notifyDeadlines({})).toEqual({ sent: 0, empty: 0, failed: 0, skipped: true, directMessages: noDm })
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

    expect(await notifyDeadlines(env)).toEqual({ sent: 2, empty: 1, failed: 1, skipped: false, directMessages: noDm })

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

  describe('管理者への DM', () => {
    const TUESDAY = new Date('2027-01-05T00:00:00Z')
    const recipient = (userId: string) => ({ organizationId: 'org-1', userId, email: `${userId}@example.com` })
    const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init)
    const posts = () =>
      fetchMock.mock.calls
        .filter(([url]) => String(url).endsWith('/chat.postMessage'))
        .map(([, init]) => JSON.parse((init as RequestInit).body as string))

    /** メールアドレスごとの応答を差し替えられる Slack */
    function mockSlack(lookup: Record<string, () => Response> = {}, post = () => json({ ok: true })) {
      fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
        if (url.endsWith('/auth.test')) return json({ ok: true, team_id: 'T1' })
        if (url.endsWith('/chat.postMessage')) return post()
        const email = new URLSearchParams(init.body as string).get('email')!
        return lookup[email]?.() ?? json({ ok: true, user: { id: `U-${email.split('@')[0]}`, team_id: 'T1' } })
      })
    }

    it('有効にした組織がなければ、Slack を呼ばない', async () => {
      await notifyDeadlines(env, TUESDAY)
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('1 人の失敗で止めず、対象や Slack アカウントがない人には送らない', async () => {
      mocks.listDeadlineDmRecipients.mockResolvedValue(['a', 'empty', 'unknown', 'guest', 'error', 'z'].map(recipient))
      mocks.findCredentialDeadlines.mockImplementation(async (_: string, scope: { userId: string }) =>
        scope.userId === 'empty' ? deadlines() : deadlines({ expiringSoon: { total: 1, items: [item()] } }),
      )
      mockSlack({
        'unknown@example.com': () => json({ ok: false, error: 'users_not_found' }),
        'guest@example.com': () => json({ ok: true, user: { id: 'U-guest', team_id: 'T1', is_restricted: true } }),
        'error@example.com': () => json({ ok: false, error: 'missing_scope' }),
      })

      const result = await notifyDeadlines(env, TUESDAY)
      expect(result.directMessages).toEqual({ sent: 2, empty: 1, failed: 1, noSlackAccount: 2 })
      expect(posts().map((body) => body.channel)).toEqual(['U-a', 'U-z'])
      expect(posts()[0].text).toContain('今日が期限')
      expect(mocks.findCredentialDeadlines).toHaveBeenCalledWith(
        'org-1',
        { kind: 'user', userId: 'a' },
        10,
        dmDigest(TUESDAY).period,
      )
    })

    it('宛先を取得できなくても、チャンネルに送った結果を返す', async () => {
      mocks.listSlackNotificationTargets.mockResolvedValue([{ organizationId: 'org-1', team: null, channelIds: ['C1'] }])
      mocks.listDeadlineDmRecipients.mockRejectedValue(new Error('db'))
      mockSlack()
      expect(await notifyDeadlines(env, TUESDAY)).toMatchObject({ sent: 1, directMessages: { failed: 1 } })
    })

    it('Slack の呼び出しの上限に達したら、指示された時間だけ待って 1 回やり直す', async () => {
      vi.useFakeTimers()
      try {
        mocks.listDeadlineDmRecipients.mockResolvedValue([recipient('a')])
        let limited = true
        mockSlack({}, () => {
          if (!limited) return json({ ok: true })
          limited = false
          return json({ ok: false }, { status: 429, headers: { 'retry-after': '3' } })
        })
        const promise = notifyDeadlines(env, TUESDAY)
        await vi.advanceTimersByTimeAsync(2_900)
        expect(posts()).toHaveLength(1)
        await vi.advanceTimersByTimeAsync(200)
        expect((await promise).directMessages).toMatchObject({ sent: 1, failed: 0 })
      } finally {
        vi.useRealTimers()
      }
    })

    it('時間内に終わらなければ、残りの人数を失敗として数えて終える', async () => {
      vi.useFakeTimers()
      try {
        mocks.listDeadlineDmRecipients.mockResolvedValue(['a', 'b', 'c'].map(recipient))
        mockSlack({}, () => {
          vi.setSystemTime(Date.now() + 280_000)
          return json({ ok: true })
        })
        expect((await notifyDeadlines(env, TUESDAY)).directMessages).toMatchObject({ sent: 1, failed: 2 })
      } finally {
        vi.useRealTimers()
      }
    })
  })
})
