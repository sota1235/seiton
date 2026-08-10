import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  viewsOpen: vi.fn().mockResolvedValue({ ok: true }),
}))

vi.mock('../views/reassign-modal', () => ({
  buildReassignModal: vi.fn().mockReturnValue({ type: 'modal', callback_id: 'reassign_owner_submit' }),
}))

import { registerEnrichmentNotOwner } from './enrichment-not-owner'
import type { WebApiClient } from '../client/web-api'

describe('enrichment_not_owner handler', () => {
  let handler: (args: Record<string, unknown>) => Promise<void>

  beforeEach(() => {
    vi.clearAllMocks()

    const mockApp = {
      action: vi.fn((_actionId: string, fn: (args: Record<string, unknown>) => Promise<void>) => {
        handler = fn
      }),
    }

    const mockWebApiClient = {} as unknown as WebApiClient

    registerEnrichmentNotOwner(mockApp as never, mockWebApiClient)
  })

  it('転送先選択モーダルを開く', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)

    await handler({
      ack,
      body: {
        type: 'block_actions',
        trigger_id: 'trigger-456',
        actions: [{
          type: 'button',
          value: JSON.stringify({ inboxItemId: 'inbox-1', locationId: 'loc-1' }),
        }],
      },
      client: { views: { open: mocks.viewsOpen } },
    })

    expect(ack).toHaveBeenCalled()
    expect(mocks.viewsOpen).toHaveBeenCalledWith(
      expect.objectContaining({
        trigger_id: 'trigger-456',
      }),
    )
  })

  it('action value が不正な場合はモーダルを開かない', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    await handler({
      ack,
      body: {
        type: 'block_actions',
        trigger_id: 'trigger-456',
        user: { id: 'U12345' },
        actions: [{ type: 'button', value: 'not json' }],
      },
      client: { views: { open: mocks.viewsOpen } },
    })

    expect(ack).toHaveBeenCalled()
    expect(mocks.viewsOpen).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })

  it('views.open が失敗した場合、ユーザーにエラーを DM で通知する', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)
    const postMessage = vi.fn().mockResolvedValue({ ok: true })
    mocks.viewsOpen.mockRejectedValueOnce(new Error('expired_trigger_id'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    await handler({
      ack,
      body: {
        type: 'block_actions',
        trigger_id: 'trigger-456',
        user: { id: 'U12345' },
        actions: [{
          type: 'button',
          value: JSON.stringify({ inboxItemId: 'inbox-1', locationId: 'loc-1' }),
        }],
      },
      client: { views: { open: mocks.viewsOpen }, chat: { postMessage } },
    })

    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'U12345',
        text: expect.stringContaining('処理に失敗しました'),
      }),
    )
    consoleError.mockRestore()
  })
})
