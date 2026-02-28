import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  snoozeInboxItem: vi.fn(),
  postMessage: vi.fn().mockResolvedValue({ ok: true }),
}))

vi.mock('../config', () => ({
  config: {
    DEFAULT_ORGANIZATION_ID: 'org-1',
  },
}))

import { registerRiskSnooze } from './risk-snooze'
import type { WebApiClient } from '../client/web-api'

describe('risk_snooze handler', () => {
  let handler: (args: Record<string, unknown>) => Promise<void>

  beforeEach(() => {
    vi.clearAllMocks()

    const mockApp = {
      action: vi.fn((_actionId: string, fn: (args: Record<string, unknown>) => Promise<void>) => {
        handler = fn
      }),
    }

    const mockWebApiClient = {
      snoozeInboxItem: mocks.snoozeInboxItem,
    } as unknown as WebApiClient

    registerRiskSnooze(mockApp as never, mockWebApiClient)
  })

  it('Inbox アイテムをスヌーズして確認メッセージを送信する', async () => {
    mocks.snoozeInboxItem.mockResolvedValue(undefined)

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
    expect(mocks.snoozeInboxItem).toHaveBeenCalledWith('inbox-1', 'org-1')
    expect(mocks.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'U12345',
        text: expect.stringContaining('スヌーズ'),
      }),
    )
  })

  it('snooze 失敗時にエラーメッセージを送信する', async () => {
    mocks.snoozeInboxItem.mockRejectedValue(new Error('API error'))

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
