import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  sendDm: vi.fn().mockResolvedValue(undefined),
  postMessage: vi.fn().mockResolvedValue({ ok: true }),
}))

vi.mock('../config', () => ({
  config: {
    DEFAULT_ORGANIZATION_ID: 'org-1',
  },
}))

import { registerReassignOwnerSubmit } from './reassign-owner-submit'
import type { WebApiClient } from '../client/web-api'

describe('reassign_owner_submit handler', () => {
  let handler: (args: Record<string, unknown>) => Promise<void>

  beforeEach(() => {
    vi.clearAllMocks()

    const mockApp = {
      view: vi.fn((_callbackId: string, fn: (args: Record<string, unknown>) => Promise<void>) => {
        handler = fn
      }),
    }

    const mockWebApiClient = {
      sendDm: mocks.sendDm,
    } as unknown as WebApiClient

    registerReassignOwnerSubmit(mockApp as never, mockWebApiClient)
  })

  it('選択されたユーザーに DM を転送する', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)

    await handler({
      ack,
      view: {
        private_metadata: JSON.stringify({
          inboxItemId: 'inbox-1',
          locationId: 'loc-1',
        }),
        state: {
          values: {
            target_user: { target_user_select: { selected_user: 'U67890' } },
          },
        },
      },
      body: { user: { id: 'U12345' } },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    expect(ack).toHaveBeenCalled()
    expect(mocks.sendDm).toHaveBeenCalledWith(
      { inboxItemId: 'inbox-1', locationId: 'loc-1', targetSlackUserId: 'U67890' },
      'org-1',
    )
    expect(mocks.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'U12345',
      }),
    )
  })

  it('転送 API が失敗した場合、ユーザーにエラーを DM で通知する', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)
    mocks.sendDm.mockRejectedValueOnce(new Error('API request failed: 404'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    await handler({
      ack,
      view: {
        private_metadata: JSON.stringify({ inboxItemId: 'inbox-1', locationId: 'loc-1' }),
        state: {
          values: {
            target_user: { target_user_select: { selected_user: 'U67890' } },
          },
        },
      },
      body: { user: { id: 'U12345' } },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    expect(mocks.postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        channel: 'U12345',
        text: expect.stringContaining('処理に失敗しました'),
      }),
    )
    consoleError.mockRestore()
  })

  it('private_metadata が不正な場合は転送 API を呼ばない', async () => {
    const ack = vi.fn().mockResolvedValue(undefined)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    await handler({
      ack,
      view: {
        private_metadata: JSON.stringify({ inboxItemId: 'inbox-1' }),
        state: {
          values: {
            target_user: { target_user_select: { selected_user: 'U67890' } },
          },
        },
      },
      body: { user: { id: 'U12345' } },
      client: { chat: { postMessage: mocks.postMessage } },
    })

    expect(mocks.sendDm).not.toHaveBeenCalled()
    consoleError.mockRestore()
  })
})
