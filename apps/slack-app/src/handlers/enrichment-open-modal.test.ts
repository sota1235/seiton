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
import { buildEnrichmentModal } from '../views/enrichment-modal'
import type { WebApiClient } from '../client/web-api'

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
        actions: [{
          type: 'button',
          value: JSON.stringify({ locationId: 'loc-1' }),
        }],
      },
      client: { views: { open: mocks.viewsOpen } },
    })

    expect(ack).toHaveBeenCalled()
    // 操作対象の組織は渡さない（web が自身の設定で決める）
    expect(mocks.getLocation).toHaveBeenCalledWith('loc-1')
    expect(mocks.getTeams).toHaveBeenCalledWith()
    expect(mocks.getCredentialOptions).toHaveBeenCalledWith()
    expect(mocks.viewsOpen).toHaveBeenCalledWith(
      expect.objectContaining({
        trigger_id: 'trigger-123',
      }),
    )
  })

  it('モーダルに預ける値は Location の ID と表示用のキャッシュだけ', async () => {
    const locationDetail = {
      location: { id: 'loc-1', identifier: 'ghp_****abcd' },
      credential: null,
      unlinkedLocations: [],
    }
    mocks.getLocation.mockResolvedValue(locationDetail)
    mocks.getTeams.mockResolvedValue({ items: [{ id: 'team-1', name: 'Platform' }] })
    mocks.getCredentialOptions.mockResolvedValue({ services: [] })

    await handler({
      ack: vi.fn().mockResolvedValue(undefined),
      body: {
        type: 'block_actions',
        trigger_id: 'trigger-123',
        actions: [{ type: 'button', value: JSON.stringify({ locationId: 'loc-1' }) }],
      },
      client: { views: { open: mocks.viewsOpen } },
    })

    const privateMetadata = vi.mocked(buildEnrichmentModal).mock.calls[0]?.[1] as string
    expect(JSON.parse(privateMetadata)).toEqual({
      locationId: 'loc-1',
      cachedLocationDetail: locationDetail,
      cachedTeams: [{ id: 'team-1', name: 'Platform' }],
    })
  })

  it('以前の形式のボタン（inboxItemId 付き）からも開ける', async () => {
    mocks.getLocation.mockResolvedValue({
      location: { id: 'loc-1', identifier: 'ghp_****abcd' },
      credential: null,
      unlinkedLocations: [],
    })
    mocks.getTeams.mockResolvedValue({ items: [] })
    mocks.getCredentialOptions.mockResolvedValue({ services: [] })

    await handler({
      ack: vi.fn().mockResolvedValue(undefined),
      body: {
        type: 'block_actions',
        trigger_id: 'trigger-123',
        actions: [{
          type: 'button',
          value: JSON.stringify({ locationId: 'loc-1', inboxItemId: 'inbox-1' }),
        }],
      },
      client: { views: { open: mocks.viewsOpen } },
    })

    expect(mocks.getLocation).toHaveBeenCalledWith('loc-1')
    expect(mocks.viewsOpen).toHaveBeenCalledTimes(1)
    const privateMetadata = vi.mocked(buildEnrichmentModal).mock.calls[0]?.[1] as string
    expect(JSON.parse(privateMetadata)).not.toHaveProperty('inboxItemId')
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
          value: JSON.stringify({ locationId: 'loc-1' }),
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
        actions: [{ type: 'button', value: JSON.stringify({ inboxItemId: 'inbox-1' }) }],
      },
      client: { views: { open: mocks.viewsOpen } },
    })

    expect(ack).toHaveBeenCalled()
    expect(mocks.getLocation).not.toHaveBeenCalled()
    expect(mocks.viewsOpen).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })
})
