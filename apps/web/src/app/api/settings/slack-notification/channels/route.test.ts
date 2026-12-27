import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({ usersFindFirst: vi.fn(), listSlackChannels: vi.fn() }))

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
  listSlackChannels: mocks.listSlackChannels,
}))

import { SlackChannelError } from '@/lib/slack-channels'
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
    const list = { channels: [{ id: 'C1', name: 'alerts', isPrivate: true, isExternal: false, isMember: true }], truncated: false }
    mocks.listSlackChannels.mockResolvedValue(list)
    expect(await (await get()).json()).toEqual(list)
  })

  it('member には返さない', async () => {
    mocks.usersFindFirst.mockResolvedValue({ role: 'member' })
    expect((await get()).status).toBe(403)
    expect(mocks.listSlackChannels).not.toHaveBeenCalled()
  })

  it.each([
    ['NOT_CONFIGURED', 503],
    ['MISSING_SCOPE', 502],
  ] as const)('%s は理由を付けて %i を返す', async (code, status) => {
    mocks.listSlackChannels.mockRejectedValue(new SlackChannelError('理由', code))
    const res = await get()
    expect(res.status).toBe(status)
    expect(await res.json()).toEqual({ error: '理由', code })
  })
})
