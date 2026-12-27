import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  usersFindFirst: vi.fn(),
  getSlackNotificationChannel: vi.fn(),
  updateSlackNotificationChannel: vi.fn(),
  ensureSlackChannelJoined: vi.fn(),
}))

vi.mock('@/lib/auth', () => ({ auth: mocks.auth }))
vi.mock('@seiton/db', () => ({
  db: {
    query: {
      organizations: { findFirst: vi.fn().mockResolvedValue({ id: 'org-1' }) },
      users: { findFirst: mocks.usersFindFirst },
    },
  },
  organizations: { id: 'id' },
  users: { id: 'id' },
  assertValidActor: vi.fn(),
  getSlackNotificationChannel: mocks.getSlackNotificationChannel,
  updateSlackNotificationChannel: mocks.updateSlackNotificationChannel,
}))

vi.mock('@/lib/slack-channels', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/slack-channels')>()),
  ensureSlackChannelJoined: mocks.ensureSlackChannelJoined,
}))

import { SlackChannelError } from '@/lib/slack-channels'
import { GET, PUT } from './route'

const ctx = { params: Promise.resolve({}) }
const request = (init?: RequestInit) =>
  new Request('http://localhost/api/settings/slack-notification', init) as unknown as NextRequest
const put = (body: unknown) => PUT(request({ method: 'PUT', body: JSON.stringify(body) }), ctx)

beforeEach(() => {
  vi.clearAllMocks()
  mocks.auth.mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } })
  mocks.usersFindFirst.mockResolvedValue({ role: 'admin' })
})

describe('/api/settings/slack-notification', () => {
  it('自分の組織の設定を返す', async () => {
    mocks.getSlackNotificationChannel.mockResolvedValue('C0123456789')
    const res = await GET(request(), ctx)
    expect(await res.json()).toEqual({ channelId: 'C0123456789' })
    expect(mocks.getSlackNotificationChannel).toHaveBeenCalledWith('org-1')
  })

  it.each([['C0123456789'], [null]])('admin は %s を保存できる', async (channelId) => {
    expect((await put({ channelId })).status).toBe(200)
    expect(mocks.updateSlackNotificationChannel).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', channelId }),
    )
  })

  it.each([['#general'], ['U0123456789'], ['c0123456789'], ['']])('チャンネル ID でない値（%s）は 400', async (channelId) => {
    expect((await put({ channelId })).status).toBe(400)
    expect(mocks.updateSlackNotificationChannel).not.toHaveBeenCalled()
  })

  it('保存の前にチャンネルに参加し、参加できなければ理由を返して保存しない', async () => {
    await put({ channelId: null })
    expect(mocks.ensureSlackChannelJoined).not.toHaveBeenCalled()

    vi.clearAllMocks()
    mocks.ensureSlackChannelJoined.mockRejectedValueOnce(new SlackChannelError('理由', 'INVALID_CHANNEL'))
    const res = await put({ channelId: 'C0123456789' })
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '理由', code: 'INVALID_CHANNEL' })
    expect(mocks.updateSlackNotificationChannel).not.toHaveBeenCalled()
  })

  it('member は変更できない', async () => {
    mocks.usersFindFirst.mockResolvedValue({ role: 'member' })
    expect((await put({ channelId: 'C0123456789' })).status).toBe(403)
    expect(mocks.updateSlackNotificationChannel).not.toHaveBeenCalled()
  })
})
