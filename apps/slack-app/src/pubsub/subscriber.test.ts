import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockOn = vi.fn()
const mockSubscription = vi.fn().mockReturnValue({ on: mockOn })

vi.mock('@google-cloud/pubsub', () => {
  return {
    PubSub: function () {
      return { subscription: mockSubscription }
    },
  }
})

vi.mock('../config', () => ({
  config: {
    PUBSUB_PROJECT_ID: 'test-project',
  },
}))

const { startSubscribers } = await import('./subscriber')

describe('startSubscribers', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('サブスクリプションを登録してメッセージリスナーを設定する', () => {
    const handler = vi.fn()

    startSubscribers({ 'test-subscription': handler })

    expect(mockSubscription).toHaveBeenCalledWith('test-subscription')
    expect(mockOn).toHaveBeenCalledWith('message', expect.any(Function))
  })

  it('メッセージを受信したらハンドラを呼び出して ack する', async () => {
    const handler = vi.fn().mockResolvedValue(undefined)
    const mockMessage = { ack: vi.fn(), nack: vi.fn() }

    startSubscribers({ 'test-subscription': handler })

    const messageListener = mockOn.mock.calls[0]![1] as (msg: unknown) => Promise<void>
    await messageListener(mockMessage)

    expect(handler).toHaveBeenCalledWith(mockMessage)
    expect(mockMessage.ack).toHaveBeenCalled()
    expect(mockMessage.nack).not.toHaveBeenCalled()
  })

  it('ハンドラがエラーを投げたら nack する', async () => {
    const handler = vi.fn().mockRejectedValue(new Error('handler error'))
    const mockMessage = { ack: vi.fn(), nack: vi.fn() }

    startSubscribers({ 'test-subscription': handler })

    const messageListener = mockOn.mock.calls[0]![1] as (msg: unknown) => Promise<void>
    await messageListener(mockMessage)

    expect(mockMessage.nack).toHaveBeenCalled()
    expect(mockMessage.ack).not.toHaveBeenCalled()
  })
})
