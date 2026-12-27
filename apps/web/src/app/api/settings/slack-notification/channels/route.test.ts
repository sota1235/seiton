import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ usersFindFirst: vi.fn(), listJoinedSlackChannels: vi.fn() }))

vi.mock('@/lib/auth', () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: 'user-1', organizationId: 'org-1' } }),
}))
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
}))
vi.mock('@/lib/slack-channels', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/slack-channels')>()),
  listJoinedSlackChannels: mocks.listJoinedSlackChannels,
}))

import { SlackChannelListError } from '@/lib/slack-channels'
import { GET } from './route'

const get = () =>
  GET(new Request('http://localhost/api/settings/slack-notification/channels') as unknown as NextRequest, {
    params: Promise.resolve({}),
  })

beforeEach(() => {
  vi.clearAllMocks()
  mocks.usersFindFirst.mockResolvedValue({ role: 'admin' })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('GET /api/settings/slack-notification/channels', () => {
  it('admin にチャンネルを返す', async () => {
    const channels = [{ id: 'C1', name: 'alerts', isPrivate: true }]
    mocks.listJoinedSlackChannels.mockResolvedValue(channels)
    expect(await (await get()).json()).toEqual({ channels })
  })

  it('member には返さない', async () => {
    mocks.usersFindFirst.mockResolvedValue({ role: 'member' })
    expect((await get()).status).toBe(403)
    expect(mocks.listJoinedSlackChannels).not.toHaveBeenCalled()
  })

  it.each([
    ['NOT_CONFIGURED', 503],
    ['MISSING_SCOPE', 502],
  ] as const)('%s は理由を付けて %i を返す', async (code, status) => {
    mocks.listJoinedSlackChannels.mockRejectedValue(new SlackChannelListError('理由', code))
    const res = await get()
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error: '理由', code })
  })
})
