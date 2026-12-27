import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  usersFindFirst: vi.fn(),
  assertTeamNotificationsManageable: vi.fn(),
  assertTeamSlackChannelAddable: vi.fn(),
  getTeamSlackChannels: vi.fn(),
  addTeamSlackChannel: vi.fn(),
  removeTeamSlackChannel: vi.fn(),
  ensureSlackChannelJoined: vi.fn(),
  listSlackChannels: vi.fn(),
  listSlackChannelsVisibleTo: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({
  auth: async () => ({ user: { id: 'user-1', organizationId: 'org-1' } }),
}))
vi.mock('@seiton/db', () => {
  class TeamServiceError extends Error {
    constructor(message: string, public readonly code: string) {
      super(message)
    }
  }
  return {
    db: {
      query: {
        organizations: { findFirst: async () => ({ id: 'org-1' }) },
        users: { findFirst: mocks.usersFindFirst },
      },
    },
    organizations: { id: 'id' },
    users: { id: 'id' },
    assertValidActor: vi.fn(),
    TeamServiceError,
    assertTeamNotificationsManageable: mocks.assertTeamNotificationsManageable,
    assertTeamSlackChannelAddable: mocks.assertTeamSlackChannelAddable,
    getTeamSlackChannels: mocks.getTeamSlackChannels,
    addTeamSlackChannel: mocks.addTeamSlackChannel,
    removeTeamSlackChannel: mocks.removeTeamSlackChannel,
  }
})
vi.mock('@/lib/slack-channels', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/slack-channels')>()),
  ensureSlackChannelJoined: mocks.ensureSlackChannelJoined,
  listSlackChannels: mocks.listSlackChannels,
  listSlackChannelsVisibleTo: mocks.listSlackChannelsVisibleTo,
}))

import { TeamServiceError } from '@seiton/db'
import { GET as getOptions } from '../slack-channel-options/route'
import { POST } from './route'
import { DELETE } from './[channelId]/route'

const TEAM_ID = 'team-1'
const CHANNEL_ID = 'C0123456789'
const EMAIL = 'member@example.com'
const ctx = { params: Promise.resolve({ teamId: TEAM_ID, channelId: CHANNEL_ID }) }
const request = (init?: RequestInit) => new Request('http://localhost/api', init) as unknown as NextRequest
const post = () => POST(request({ method: 'POST', body: JSON.stringify({ channelId: CHANNEL_ID }) }), ctx)
const forbidden = () => new TeamServiceError('権限がありません', 'FORBIDDEN')

beforeEach(() => {
  vi.resetAllMocks()
  mocks.usersFindFirst.mockResolvedValue({ role: 'member', email: EMAIL })
})

describe('チームの通知チャンネル API', () => {
  it('メンバーは、本人に見えるチャンネルに限って追加できる', async () => {
    expect((await post()).status).toBe(201)
    expect(mocks.ensureSlackChannelJoined).toHaveBeenCalledWith(CHANNEL_ID, { visibleTo: EMAIL })
    expect(mocks.addTeamSlackChannel).toHaveBeenCalledWith(
      expect.objectContaining({ teamId: TEAM_ID, organizationId: 'org-1', role: 'member', channelId: CHANNEL_ID }),
    )
  })

  it('admin には見える範囲の制限をかけない', async () => {
    mocks.usersFindFirst.mockResolvedValue({ role: 'admin', email: EMAIL })
    expect((await post()).status).toBe(201)
    expect(mocks.ensureSlackChannelJoined).toHaveBeenCalledWith(CHANNEL_ID, {})
  })

  it.each([
    ['FORBIDDEN', 403],
    ['TOO_MANY_CHANNELS', 409],
    ['DUPLICATE_CHANNEL', 409],
  ])('追加できない（%s）ときは、Slack App を参加させない', async (code, status) => {
    mocks.assertTeamSlackChannelAddable.mockRejectedValue(new TeamServiceError('追加できません', code as 'FORBIDDEN'))
    expect((await post()).status).toBe(status)
    expect(mocks.ensureSlackChannelJoined).not.toHaveBeenCalled()
    expect(mocks.addTeamSlackChannel).not.toHaveBeenCalled()
  })

  it('選択肢は、変更できる人にだけ本人の見える範囲で返す', async () => {
    mocks.listSlackChannelsVisibleTo.mockResolvedValue({ channels: [], truncated: false })
    expect((await getOptions(request(), ctx)).status).toBe(200)
    expect(mocks.listSlackChannelsVisibleTo).toHaveBeenCalledWith(EMAIL, { refresh: false })
    expect(mocks.listSlackChannels).not.toHaveBeenCalled()

    mocks.listSlackChannelsVisibleTo.mockClear()
    mocks.assertTeamNotificationsManageable.mockRejectedValue(forbidden())
    expect((await getOptions(request(), ctx)).status).toBe(403)
    expect(mocks.listSlackChannelsVisibleTo).not.toHaveBeenCalled()
  })

  it('削除の可否はサービスの判定に従う', async () => {
    expect((await DELETE(request({ method: 'DELETE' }), ctx)).status).toBe(200)
    mocks.removeTeamSlackChannel.mockRejectedValue(forbidden())
    expect((await DELETE(request({ method: 'DELETE' }), ctx)).status).toBe(403)
  })
})
