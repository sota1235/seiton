import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ conversations: vi.fn() }))
vi.mock('@slack/web-api', () => ({
  ErrorCode: { PlatformError: 'slack_webapi_platform_error' },
  WebClient: function WebClient() {
    return { users: { conversations: mocks.conversations } }
  },
}))

import { listJoinedSlackChannels } from './slack-channels'

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('SLACK_BOT_TOKEN', 'xoxb-test')
})
afterEach(() => vi.unstubAllEnvs())

describe('listJoinedSlackChannels', () => {
  it('全ページを取得し、名前順に返す', async () => {
    mocks.conversations
      .mockResolvedValueOnce({
        channels: [{ id: 'C2', name: 'security' }, { id: 'C9' }],
        response_metadata: { next_cursor: 'next' },
      })
      .mockResolvedValueOnce({
        channels: [{ id: 'C1', name: 'alerts', is_private: true }],
        response_metadata: { next_cursor: '' },
      })

    expect(await listJoinedSlackChannels()).toEqual([
      { id: 'C1', name: 'alerts', isPrivate: true },
      { id: 'C2', name: 'security', isPrivate: false },
    ])
    expect(mocks.conversations).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: 'next' }))
  })

  it('ページが続いても取得を打ち切る', async () => {
    mocks.conversations.mockResolvedValue({ channels: [], response_metadata: { next_cursor: 'next' } })
    await listJoinedSlackChannels()
    expect(mocks.conversations).toHaveBeenCalledTimes(10)
  })

  it('トークンがなければ Slack を呼ばない', async () => {
    vi.stubEnv('SLACK_BOT_TOKEN', '')
    await expect(listJoinedSlackChannels()).rejects.toMatchObject({ code: 'NOT_CONFIGURED' })
    expect(mocks.conversations).not.toHaveBeenCalled()
  })

  it.each([
    [{ code: 'slack_webapi_platform_error', data: { error: 'missing_scope' } }, 'MISSING_SCOPE'],
    [{ code: 'slack_webapi_platform_error', data: { error: 'invalid_auth' } }, 'SLACK_ERROR'],
    [new Error('timeout'), 'SLACK_ERROR'],
  ])('Slack のエラー %# を %s に変換する', async (error, code) => {
    mocks.conversations.mockRejectedValue(error)
    await expect(listJoinedSlackChannels()).rejects.toMatchObject({ code })
  })
})
