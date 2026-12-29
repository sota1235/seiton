import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LeakToNotify } from '@seiton/db'

const mocks = vi.hoisted(() => ({
  listLeaksToNotify: vi.fn(),
  listSlackNotificationTargets: vi.fn(),
  markLeaksNotified: vi.fn(),
}))
vi.mock('@seiton/db', () => mocks)

import { buildLeakMessage, notifyLeaks } from './leak-notification'

const WEB = 'https://seiton.example.com'
const leak = (over: Partial<LeakToNotify> = {}): LeakToNotify => ({
  organizationId: 'org-1',
  leakId: 'leak-1',
  identifier: 'AKIAKKKKKKKKKKKKKKKK',
  state: 'active',
  credential: { id: 'cred-1', name: 'ci-deploy' },
  serviceName: 'AWS',
  keyTypeName: 'IAM Access Key',
  repository: 'owner/repo',
  placeCount: 1,
  ownerTeamIds: [],
  admins: [],
  ...over,
})
const unregistered = (over: Partial<LeakToNotify> = {}) => leak({ state: 'unregistered', credential: null, ...over })
const sectionText = (message: ReturnType<typeof buildLeakMessage>) => (message.blocks[1]!['text'] as { text: string }).text

describe('buildLeakMessage', () => {
  it('台帳にあるキーは Credential へ、ないキーは ID を載せて漏洩の詳細へリンクする', () => {
    const text = sectionText(buildLeakMessage([leak({ placeCount: 3 }), unregistered()], WEB, 'title'))
    expect(text).toContain(`<${WEB}/inventory/credentials/cred-1|ci-deploy（AWS / IAM Access Key）>  \`owner/repo\`など 3 か所`)
    expect(text).toContain(`<${WEB}/inbox/leaks/leak-1|AKIAKKKKKKKKKKKKKKKK（AWS / IAM Access Key）>  台帳になし  \`owner/repo\``)
  })

  it('10 件を超える分は件数だけにし、長い名前でも Slack の上限を超えない', () => {
    const long = { credential: { id: 'c', name: '&'.repeat(200) }, repository: `o/${'r'.repeat(198)}` }
    const text = sectionText(buildLeakMessage(Array.from({ length: 12 }, () => leak(long)), WEB, 'title'))
    expect(text.length).toBeLessThanOrEqual(3000)
    const short = sectionText(buildLeakMessage(Array.from({ length: 12 }, () => leak()), WEB, 'title'))
    expect(short).toMatch(/ほか 2 件$/)
  })

  it('名前とタイトルに含まれるメンションの記法を無効にする', () => {
    const message = buildLeakMessage([leak({ credential: { id: 'c', name: '<!channel>' } })], WEB, '<!here>')
    expect(message.text).not.toContain('<!here>')
    expect(sectionText(message)).not.toContain('<!channel>')
  })
})

describe('notifyLeaks', () => {
  const env = { SLACK_BOT_TOKEN: 'xoxb-test', SEITON_WEB_URL: WEB }
  const fetchMock = vi.fn()
  const json = (body: unknown) => new Response(JSON.stringify(body))
  const user = (over = {}) => ({ id: 'U1', team_id: 'T1', deleted: false, is_bot: false, ...over })

  beforeEach(() => {
    vi.resetAllMocks()
    vi.stubGlobal('fetch', fetchMock)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.listSlackNotificationTargets.mockResolvedValue([])
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith('auth.test')) return json({ ok: true, team_id: 'T1' })
      if (url.endsWith('users.lookupByEmail')) return json({ ok: true, user: user() })
      return json({ ok: true })
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  const posted = () =>
    fetchMock.mock.calls
      .filter(([url]) => (url as string).endsWith('chat.postMessage'))
      .map(([, init]) => JSON.parse((init as RequestInit).body as string) as { channel: string; text: string; blocks: unknown[] })

  it('トークンがなければ何もしない', async () => {
    await notifyLeaks({})
    expect(mocks.listLeaksToNotify).not.toHaveBeenCalled()
  })

  it('24 時間以内に見つかったものだけを対象にする', async () => {
    mocks.listLeaksToNotify.mockResolvedValue([])
    await notifyLeaks(env, new Date('2027-01-02T00:00:00Z'))
    expect(mocks.listLeaksToNotify).toHaveBeenCalledWith(new Date('2027-01-01T00:00:00Z'))
  })

  it('チームのチャンネルにはそのチームのもの、組織のチャンネルには残りだけを送る', async () => {
    mocks.listSlackNotificationTargets.mockResolvedValue([
      { organizationId: 'org-1', team: null, channelIds: ['C-org'] },
      { organizationId: 'org-1', team: { id: 'team-1', name: 'Platform' }, channelIds: ['C-team'] },
      { organizationId: 'org-2', team: null, channelIds: ['C-other'] },
    ])
    mocks.listLeaksToNotify.mockResolvedValue([
      leak({ identifier: 'A', credential: { id: 'a', name: 'routed' }, ownerTeamIds: ['team-1'] }),
      leak({ identifier: 'B', credential: { id: 'b', name: 'no-channel' }, ownerTeamIds: ['team-2'] }),
      unregistered({ identifier: 'C' }),
    ])

    expect(await notifyLeaks(env)).toEqual({ sent: 2, failed: 0, noSlackAccount: 0 })
    const messages = posted()
    expect(messages.map(({ channel, text }) => [channel, text])).toEqual([
      ['C-org', '漏洩したキーが見つかりました（2 件）'],
      ['C-team', '漏洩したキーが見つかりました（Platform）（1 件）'],
    ])
    expect(JSON.stringify(messages[0])).not.toContain('routed')
    expect(mocks.markLeaksNotified.mock.calls).toEqual([
      ['org-1', ['B', 'C']],
      ['org-1', ['A']],
    ])
  })

  it('管理者には、管理するものだけを 1 通にまとめて DM で送る', async () => {
    const admin = { userId: 'u1', email: 'u1@example.com' }
    mocks.listLeaksToNotify.mockResolvedValue([
      leak({ identifier: 'A', admins: [admin] }),
      leak({ identifier: 'B', admins: [admin] }),
      leak({ identifier: 'C' }),
    ])
    expect(await notifyLeaks(env)).toMatchObject({ sent: 1 })
    expect(posted()).toMatchObject([{ channel: 'U1', text: expect.stringContaining('（2 件）') }])
    expect(mocks.markLeaksNotified.mock.calls).toEqual([['org-1', ['A', 'B']]])
  })

  it('送れなかったものは記録せず、ほかの宛先には送る', async () => {
    mocks.listSlackNotificationTargets.mockResolvedValue([
      { organizationId: 'org-1', team: null, channelIds: ['C1'] },
      { organizationId: 'org-1', team: { id: 'team-1', name: 'Platform' }, channelIds: ['C2'] },
    ])
    mocks.listLeaksToNotify.mockResolvedValue([
      leak({ identifier: 'A' }),
      leak({ identifier: 'B', ownerTeamIds: ['team-1'] }),
    ])
    fetchMock.mockResolvedValueOnce(json({ ok: false, error: 'not_in_channel' }))

    expect(await notifyLeaks(env)).toEqual({ sent: 1, failed: 1, noSlackAccount: 0 })
    expect(mocks.markLeaksNotified.mock.calls).toEqual([['org-1', ['B']]])
  })

  it('Slack のゲストには送らず、記録もしない', async () => {
    mocks.listLeaksToNotify.mockResolvedValue([leak({ admins: [{ userId: 'u1', email: 'u1@example.com' }] })])
    fetchMock.mockImplementation(async (url: string) =>
      json(url.endsWith('auth.test') ? { ok: true, team_id: 'T1' } : { ok: true, user: user({ is_restricted: true }) }),
    )
    expect(await notifyLeaks(env)).toEqual({ sent: 0, failed: 0, noSlackAccount: 1 })
    expect(posted()).toEqual([])
    expect(mocks.markLeaksNotified).not.toHaveBeenCalled()
  })
})
