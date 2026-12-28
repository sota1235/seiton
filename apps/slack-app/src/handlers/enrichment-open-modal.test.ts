import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  getLocation: vi.fn(),
  getTeams: vi.fn(),
  getCredentialOptions: vi.fn(),
  viewsOpen: vi.fn().mockResolvedValue({ ok: true }),
}))

vi.mock('../views/enrichment-modal', () => ({
  buildEnrichmentModal: vi.fn().mockReturnValue({ type: 'modal', callback_id: 'enrichment_submit' }),
}))

import { registerEnrichmentOpenModal } from './enrichment-open-modal'
import type { WebApiClient } from '../client/web-api'
import { buildEnrichmentModal } from '../views/enrichment-modal'

describe('enrichment_open_modal handler', () => {
  let handler: (args: Record<string, unknown>) => Promise<void>

  beforeEach(() => {
    vi.clearAllMocks()

    const mockApp = {
      action: vi.fn((actionId: string, fn: (args: Record<string, unknown>) => Promise<void>) => {
        handler = fn
      }),
    }

    const mockWebApiClient = {
      getLocation: mocks.getLocation,
      getTeams: mocks.getTeams,
      getCredentialOptions: mocks.getCredentialOptions,
    } as unknown as WebApiClient

    registerEnrichmentOpenModal(mockApp as never, mockWebApiClient)
  })

  it('Location 情報を取得してモーダルを開く', async () => {
    mocks.getLocation.mockResolvedValue({
      location: { id: 'loc-1', identifier: 'ghp_****abcd' },
      credential: null,
      unlinkedLocations: [],
    })
    mocks.getTeams.mockResolvedValue({
      items: [{ id: 'team-1', name: 'Platform' }],
    })
    mocks.getCredentialOptions.mockResolvedValue({
      services: [{ id: 'svc-1', name: 'GitHub', keyTypes: [{ id: 'kt-1', name: 'PAT' }] }],
    })

    const ack = vi.fn().mockResolvedValue(undefined)

    await handler({
      ack,
      body: {
        type: 'block_actions',
        trigger_id: 'trigger-123',
        user: { id: 'U12345' },
        actions: [{
          type: 'button',
          value: JSON.stringify({ locationId: 'loc-1', inboxItemId: 'inbox-1' }),
        }],
      },
      client: { views: { open: mocks.viewsOpen } },
    })

    expect(ack).toHaveBeenCalled()
    expect(mocks.getLocation).toHaveBeenCalledWith('loc-1', 'U12345')
    expect(mocks.viewsOpen).toHaveBeenCalledWith(
      expect.objectContaining({
        trigger_id: 'trigger-123',
      }),
    )
  })

  it.each([
    ['少なければ、取り直しを省くため一覧も載せる', 1, true],
    ['多くて Slack の上限を超えるなら、一覧を載せない', 40, false],
  ])('private_metadata は候補が%s', async (_label, count, cached) => {
    mocks.getLocation.mockResolvedValue({
      location: { id: 'loc-1', identifier: 'KEY' },
      credential: null,
      unlinkedLocations: Array.from({ length: count }, (_, i) => ({
        id: `location-${i}`, identifier: 'KEY', serviceName: 'GitHub', path: `organization/repository-${i}`, integrationName: null,
      })),
    })
    mocks.getTeams.mockResolvedValue({ items: [] })
    mocks.getCredentialOptions.mockResolvedValue({ services: [] })

    await handler({
      ack: vi.fn().mockResolvedValue(undefined),
      body: {
        type: 'block_actions',
        trigger_id: 'trigger-123',
        user: { id: 'U12345' },
        actions: [{ type: 'button', value: JSON.stringify({ locationId: 'loc-1', inboxItemId: 'inbox-1' }) }],
      },
      client: { views: { open: mocks.viewsOpen } },
    })

    const metadata = vi.mocked(buildEnrichmentModal).mock.calls[0]![1]
    expect(metadata.length).toBeLessThanOrEqual(3000)
    expect(JSON.parse(metadata)).toMatchObject({ locationId: 'loc-1', inboxItemId: 'inbox-1' })
    expect('cachedLocationDetail' in JSON.parse(metadata)).toBe(cached)
  })

  it('すでに登録済みなら、モーダルを開かずに知らせる', async () => {
    mocks.getLocation.mockResolvedValue({
      location: { id: 'loc-1', identifier: 'KEY' },
      credential: { id: 'cred-1', serviceName: 'GitHub' },
      unlinkedLocations: [],
    })
    mocks.getTeams.mockResolvedValue({ items: [] })
    mocks.getCredentialOptions.mockResolvedValue({ services: [] })
    const postMessage = vi.fn().mockResolvedValue({ ok: true })

    await handler({
      ack: vi.fn().mockResolvedValue(undefined),
      body: {
        type: 'block_actions',
        trigger_id: 'trigger-123',
        user: { id: 'U12345' },
        actions: [{ type: 'button', value: JSON.stringify({ locationId: 'loc-1', inboxItemId: 'inbox-1' }) }],
      },
      client: { views: { open: mocks.viewsOpen }, chat: { postMessage } },
    })

    expect(mocks.viewsOpen).not.toHaveBeenCalled()
    expect(postMessage).toHaveBeenCalledWith({ channel: 'U12345', text: expect.stringContaining('すでに seiton に登録されています') })
  })

  it('Web API が失敗した場合、ユーザーにエラーを DM で通知する', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)
    const postMessage = vi.fn().mockResolvedValue({ ok: true })
    mocks.getLocation.mockRejectedValueOnce(new Error('API request failed: 500'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    await handler({
      ack,
      body: {
        type: 'block_actions',
        trigger_id: 'trigger-123',
        user: { id: 'U12345' },
        actions: [{
          type: 'button',
          value: JSON.stringify({ locationId: 'loc-1', inboxItemId: 'inbox-1' }),
        }],
      },
      client: { views: { open: mocks.viewsOpen }, chat: { postMessage } },
    })

    expect(mocks.viewsOpen).not.toHaveBeenCalled()
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'U12345',
        text: expect.stringContaining('処理に失敗しました'),
      }),
    )
    consoleError.mockRestore()
  })

  it('action value が不正な場合は API を呼ばない', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    await handler({
      ack,
      body: {
        type: 'block_actions',
        trigger_id: 'trigger-123',
        user: { id: 'U12345' },
        actions: [{ type: 'button', value: JSON.stringify({ locationId: 'loc-1' }) }],
      },
      client: { views: { open: mocks.viewsOpen } },
    })

    expect(ack).toHaveBeenCalled()
    expect(mocks.getLocation).not.toHaveBeenCalled()
    expect(mocks.viewsOpen).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })
})
