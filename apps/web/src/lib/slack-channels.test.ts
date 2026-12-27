import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  info: vi.fn(),
  join: vi.fn(),
  lookupByEmail: vi.fn(),
  userConversations: vi.fn(),
}))
vi.mock('@slack/web-api', () => ({
  ErrorCode: { PlatformError: 'slack_webapi_platform_error' },
  WebClient: function WebClient() {
    return {
      conversations: mocks,
      users: { lookupByEmail: mocks.lookupByEmail, conversations: mocks.userConversations },
    }
  },
}))

import {
  clearSlackChannelCache,
  ensureSlackChannelJoined,
  listSlackChannels,
  listSlackChannelsVisibleTo,
} from './slack-channels'

const slackError = (error: string) => ({ code: 'slack_webapi_platform_error', data: { error } })

beforeEach(() => {
  vi.resetAllMocks()
  clearSlackChannelCache()
  vi.stubEnv('SLACK_BOT_TOKEN', 'xoxb-test')
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('listSlackChannels', () => {
  it('参加していないものも含めて全ページを取得し、名前順に返す', async () => {
    mocks.list
      .mockResolvedValueOnce({
        channels: [{ id: 'C2', name: 'security', is_member: false }, { id: 'C9' }, { id: 'C3', name: 'partner', is_ext_shared: true }, { id: 'C4', name: 'pending', is_pending_ext_shared: true }],
        response_metadata: { next_cursor: 'next' },
      })
      .mockResolvedValueOnce({
        channels: [{ id: 'C1', name: 'alerts', is_private: true, is_member: true }],
        response_metadata: { next_cursor: '' },
      })

    expect(await listSlackChannels()).toEqual({
      channels: [
        { id: 'C1', name: 'alerts', isPrivate: true, isExternal: false, isMember: true },
        { id: 'C3', name: 'partner', isPrivate: false, isExternal: true, isMember: false },
        { id: 'C4', name: 'pending', isPrivate: false, isExternal: true, isMember: false },
        { id: 'C2', name: 'security', isPrivate: false, isExternal: false, isMember: false },
      ],
      truncated: false,
    })
    expect(mocks.list).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'next' }))
  })

  it('ページが続いても取得を打ち切り、残りがあることを知らせる', async () => {
    mocks.list.mockResolvedValue({ channels: [], response_metadata: { next_cursor: 'next' } })
    expect((await listSlackChannels()).truncated).toBe(true)
    expect(mocks.list).toHaveBeenCalledTimes(10)
  })

  it('しばらくは前回の結果を使い、refresh なら 30 秒以上空いていれば取り直す', async () => {
    vi.useFakeTimers()
    mocks.list.mockResolvedValue({ channels: [] })
    await listSlackChannels()
    await listSlackChannels()
    expect(mocks.list).toHaveBeenCalledTimes(1)
    await listSlackChannels({ refresh: true })
    expect(mocks.list).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(30_000)
    await listSlackChannels({ refresh: true })
    expect(mocks.list).toHaveBeenCalledTimes(2)
  })

  it('同時に呼ばれても、Slack には 1 回だけ問い合わせる', async () => {
    mocks.list.mockResolvedValue({ channels: [] })
    await Promise.all([listSlackChannels({ refresh: true }), listSlackChannels()])
    expect(mocks.list).toHaveBeenCalledTimes(1)
  })

  it('トークンがなければ Slack を呼ばない', async () => {
    vi.stubEnv('SLACK_BOT_TOKEN', '')
    await expect(listSlackChannels()).rejects.toMatchObject({ code: 'NOT_CONFIGURED' })
    expect(mocks.list).not.toHaveBeenCalled()
  })

  it.each([
    [slackError('missing_scope'), 'MISSING_SCOPE'],
    [slackError('invalid_auth'), 'SLACK_ERROR'],
    [new Error('timeout'), 'SLACK_ERROR'],
  ])('Slack のエラー %# を %s に変換する', async (error, code) => {
    mocks.list.mockRejectedValue(error)
    await expect(listSlackChannels()).rejects.toMatchObject({ code })
  })
})

describe('ensureSlackChannelJoined', () => {
  it('参加していなければ参加し、一覧を取り直す', async () => {
    mocks.list.mockResolvedValue({ channels: [] })
    await listSlackChannels()
    mocks.info.mockResolvedValue({ channel: { is_member: false } })

    await ensureSlackChannelJoined('C1')
    expect(mocks.join).toHaveBeenCalledWith({ channel: 'C1' })
    await listSlackChannels()
    expect(mocks.list).toHaveBeenCalledTimes(2)
  })

  it('参加済みなら何もしない', async () => {
    mocks.info.mockResolvedValue({ channel: { is_member: true } })
    await ensureSlackChannelJoined('C1')
    expect(mocks.join).not.toHaveBeenCalled()
  })

  it('トークンや読み取りの権限がなければ、確かめずに通す', async () => {
    mocks.info.mockRejectedValue(slackError('missing_scope'))
    await ensureSlackChannelJoined('C1')
    vi.stubEnv('SLACK_BOT_TOKEN', '')
    await ensureSlackChannelJoined('C1')
    expect(mocks.info).toHaveBeenCalledTimes(1)
    expect(mocks.join).not.toHaveBeenCalled()
  })

  it.each([['channel_not_found', 'INVALID_CHANNEL'], ['internal_error', 'SLACK_ERROR']])(
    '確認が %s で失敗したら %s',
    async (error, code) => {
      mocks.info.mockRejectedValue(slackError(error))
      await expect(ensureSlackChannelJoined('C1')).rejects.toMatchObject({ code })
    },
  )

  it.each([
    ['アーカイブ済み', { is_archived: true, is_member: true }],
    ['社外と共有している', { is_ext_shared: true, is_member: false }],
    ['社外との共有が承認待ちの', { is_pending_ext_shared: true, is_member: false }],
  ])('%sチャンネルは、参加せずに拒否する', async (_label, channel) => {
    mocks.info.mockResolvedValue({ channel })
    await expect(ensureSlackChannelJoined('C1')).rejects.toMatchObject({ code: 'INVALID_CHANNEL' })
    expect(mocks.join).not.toHaveBeenCalled()
  })

  it.each([['missing_scope', 'MISSING_SCOPE'], ['restricted_action', 'SLACK_ERROR']])(
    '参加が %s で失敗したら %s',
    async (error, code) => {
      mocks.info.mockResolvedValue({ channel: { is_member: false } })
      mocks.join.mockRejectedValue(slackError(error))
      await expect(ensureSlackChannelJoined('C1')).rejects.toMatchObject({ code })
    },
  )
})

describe('admin でないユーザー', () => {
  const email = 'user@example.com'

  beforeEach(() => {
    mocks.list.mockResolvedValue({
      channels: [
        { id: 'C1', name: 'general' },
        { id: 'G1', name: 'mine', is_private: true, is_member: true },
        { id: 'G2', name: 'secret', is_private: true, is_member: true },
      ],
    })
    mocks.lookupByEmail.mockResolvedValue({ user: { id: 'U1' } })
    mocks.userConversations.mockResolvedValue({ channels: [{ id: 'G1' }] })
  })

  const visibleIds = async () => (await listSlackChannelsVisibleTo(email)).channels.map((channel) => channel.id)

  it('非公開チャンネルは、本人も参加しているものだけを返す', async () => {
    expect(await visibleIds()).toEqual(['C1', 'G1'])
    expect(mocks.userConversations).toHaveBeenCalledWith(expect.objectContaining({ user: 'U1', types: 'private_channel' }))
  })

  it('本人が参加しているチャンネルは全ページを確かめる', async () => {
    mocks.userConversations
      .mockResolvedValueOnce({ channels: [{ id: 'G1' }], response_metadata: { next_cursor: 'next' } })
      .mockResolvedValueOnce({ channels: [{ id: 'G2' }] })
    expect(await visibleIds()).toEqual(['C1', 'G1', 'G2'])
    expect(mocks.userConversations).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'next' }))
  })

  it.each([['users_not_found'], ['missing_scope']])('%s なら公開チャンネルだけを返す', async (error) => {
    mocks.lookupByEmail.mockRejectedValue(slackError(error))
    expect(await visibleIds()).toEqual(['C1'])
  })

  it('本人が参加していない非公開チャンネルは、見つからない扱いで拒否する', async () => {
    mocks.info.mockResolvedValue({ channel: { is_private: true, is_member: true } })
    await expect(ensureSlackChannelJoined('G2', { visibleTo: email })).rejects.toMatchObject({ code: 'INVALID_CHANNEL' })
    await ensureSlackChannelJoined('G1', { visibleTo: email })
  })

  it('公開チャンネルには参加できる', async () => {
    mocks.info.mockResolvedValue({ channel: { is_private: false, is_member: false } })
    await ensureSlackChannelJoined('C1', { visibleTo: email })
    expect(mocks.join).toHaveBeenCalledTimes(1)
  })

  it('チャンネルを確かめられないときは拒否する', async () => {
    mocks.info.mockRejectedValue(slackError('missing_scope'))
    await expect(ensureSlackChannelJoined('C1', { visibleTo: email })).rejects.toMatchObject({ code: 'NOT_CONFIGURED' })
    vi.stubEnv('SLACK_BOT_TOKEN', '')
    await expect(ensureSlackChannelJoined('C1', { visibleTo: email })).rejects.toMatchObject({ code: 'NOT_CONFIGURED' })
  })
})
