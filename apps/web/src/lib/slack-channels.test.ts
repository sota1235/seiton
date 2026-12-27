import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ list: vi.fn(), info: vi.fn(), join: vi.fn() }))
vi.mock('@slack/web-api', () => ({
  ErrorCode: { PlatformError: 'slack_webapi_platform_error' },
  WebClient: function WebClient() {
    return { conversations: mocks }
  },
}))

import { clearSlackChannelCache, ensureSlackChannelJoined, listSlackChannels } from './slack-channels'

const slackError = (error: string) => ({ code: 'slack_webapi_platform_error', data: { error } })

beforeEach(() => {
  vi.resetAllMocks()
  clearSlackChannelCache()
  vi.stubEnv('SLACK_BOT_TOKEN', 'xoxb-test')
})
afterEach(() => vi.unstubAllEnvs())

describe('listSlackChannels', () => {
  it('参加していないものも含めて全ページを取得し、名前順に返す', async () => {
    mocks.list
      .mockResolvedValueOnce({
        channels: [{ id: 'C2', name: 'security', is_member: false }, { id: 'C9' }],
        response_metadata: { next_cursor: 'next' },
      })
      .mockResolvedValueOnce({
        channels: [{ id: 'C1', name: 'alerts', is_private: true, is_member: true }],
        response_metadata: { next_cursor: '' },
      })

    expect(await listSlackChannels()).toEqual({
      channels: [
        { id: 'C1', name: 'alerts', isPrivate: true, isMember: true },
        { id: 'C2', name: 'security', isPrivate: false, isMember: false },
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

  it('しばらくは前回の結果を使い、refresh で取り直す', async () => {
    mocks.list.mockResolvedValue({ channels: [] })
    await listSlackChannels()
    await listSlackChannels()
    expect(mocks.list).toHaveBeenCalledTimes(1)
    await listSlackChannels({ refresh: true })
    expect(mocks.list).toHaveBeenCalledTimes(2)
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

  it('アーカイブ済みのチャンネルは拒否する', async () => {
    mocks.info.mockResolvedValue({ channel: { is_archived: true, is_member: true } })
    await expect(ensureSlackChannelJoined('C1')).rejects.toMatchObject({ code: 'INVALID_CHANNEL' })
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
