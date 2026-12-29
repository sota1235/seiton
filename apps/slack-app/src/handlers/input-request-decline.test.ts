import { beforeEach, describe, expect, it, vi } from 'vitest'
import { WebApiError, type WebApiClient } from '../client/web-api'
import { registerInputRequestDecline } from './input-request-decline'

const declineInputRequest = vi.fn()
const postMessage = vi.fn()

/** ボタンを押したときの処理を呼ぶ */
async function press(value: string) {
  let handler: ((args: unknown) => Promise<void>) | undefined
  const app = { action: (_id: string, fn: typeof handler) => (handler = fn) }
  registerInputRequestDecline(app as never, { declineInputRequest } as unknown as WebApiClient)
  await handler!({
    ack: vi.fn(),
    body: { type: 'block_actions', user: { id: 'U1' }, actions: [{ type: 'button', value }] },
    client: { chat: { postMessage } },
  })
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('input_request_decline', () => {
  it('押した人の回答として web に送り、本人に受け付けたことを伝える', async () => {
    await press(JSON.stringify({ locationId: 'loc-1' }))
    expect(declineInputRequest).toHaveBeenCalledWith('loc-1', 'U1')
    expect(postMessage).toHaveBeenCalledWith({ channel: 'U1', text: expect.stringContaining('回答しました') })
  })

  it('転送した後の古い DM なら、依頼が終わっていることだけを伝える', async () => {
    declineInputRequest.mockRejectedValue(new WebApiError(409, '{"code":"REQUEST_NOT_CURRENT"}'))
    await press(JSON.stringify({ locationId: 'loc-1' }))
    expect(postMessage).toHaveBeenCalledTimes(1)
    expect(postMessage).toHaveBeenCalledWith({ channel: 'U1', text: expect.stringContaining('引き継がれたか') })
  })

  it('ボタンの値が不正なら何もしない', async () => {
    await press('not json')
    expect(declineInputRequest).not.toHaveBeenCalled()
    expect(postMessage).not.toHaveBeenCalled()
  })
})
