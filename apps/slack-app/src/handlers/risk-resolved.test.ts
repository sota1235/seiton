import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  resolveInboxItem: vi.fn(),
  postMessage: vi.fn().mockResolvedValue({ ok: true }),
}))

vi.mock('../config', () => ({
  config: {
    DEFAULT_ORGANIZATION_ID: 'org-1',
  },
}))

import { registerRiskResolved } from './risk-resolved'
import type { WebApiClient } from '../client/web-api'

describe('risk_resolved handler', () => {
  let handler: (args: Record<string, unknown>) => Promise<void>

  beforeEach(() => {
    vi.clearAllMocks()

    const mockApp = {
      action: vi.fn((_actionId: string, fn: (args: Record<string, unknown>) => Promise<void>) => {
        handler = fn
      }),
    }

    const mockWebApiClient = {
      resolveInboxItem: mocks.resolveInboxItem,
    } as unknown as WebApiClient

    registerRiskResolved(mockApp as never, mockWebApiClient)
  })

  it('Inbox アイテムを resolved にして確認メッセージを送信する', async () => {
    mocks.resolveInboxItem.mockResolvedValue(undefined)

    const ack = vi.fn().mockResolvedValue(undefined)

    await handler({
      ack,
      body: {
        type: 'block_actions',
        user: { id: 'U12345' },
        actions: [{
          type: 'button',
          value: JSON.stringify({ riskId: 'risk-1', inboxItemId: 'inbox-1' }),
        }],
      },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    expect(ack).toHaveBeenCalled()
    expect(mocks.resolveInboxItem).toHaveBeenCalledWith('inbox-1', 'org-1')
    expect(mocks.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'U12345',
        text: expect.stringContaining('対応済み'),
      }),
    )
  })

  it('resolve 失敗時にエラーメッセージを送信する', async () => {
    mocks.resolveInboxItem.mockRejectedValue(new Error('API error'))

    const ack = vi.fn().mockResolvedValue(undefined)

    await handler({
      ack,
      body: {
        type: 'block_actions',
        user: { id: 'U12345' },
        actions: [{
          type: 'button',
          value: JSON.stringify({ riskId: 'risk-1', inboxItemId: 'inbox-1' }),
        }],
      },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    expect(mocks.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'U12345',
        text: expect.stringContaining('失敗'),
      }),
    )
  })
})
