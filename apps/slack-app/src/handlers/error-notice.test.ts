import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { WebApiError } from '../client/web-api'
import { notifyHandlerError, type MessagePoster } from './error-notice'

describe('notifyHandlerError', () => {
  let postMessage: ReturnType<typeof vi.fn>
  let client: MessagePoster

  beforeEach(() => {
    postMessage = vi.fn().mockResolvedValue({ ok: true })
    client = { chat: { postMessage } } as unknown as MessagePoster
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('発火ユーザーにエラーを DM で通知する', async () => {
    await notifyHandlerError({
      client,
      slackUserId: 'U12345',
      context: 'enrichment_submit',
      error: new Error('boom'),
    })

    expect(postMessage).toHaveBeenCalledTimes(1)
    const arg = postMessage.mock.calls[0]?.[0]
    expect(arg.channel).toBe('U12345')
    expect(arg.text).toContain('処理に失敗しました')
  })

  it.each([
    ['NOT_A_MEMBER', 'seiton のメンバーではない'],
    ['TARGET_NOT_A_MEMBER', '転送できませんでした'],
    ['ALREADY_LINKED', 'すでに seiton に登録されています'],
    ['LOCATION_NOT_FOUND', '見つかりません'],
    ['TOO_MANY_REQUESTS', '30 件まで'],
    ['UNKNOWN_CODE', '処理に失敗しました'],
  ])('web が %s を返したら、対処の分かる文言で伝える', async (code, expected) => {
    await notifyHandlerError({
      client,
      slackUserId: 'U12345',
      context: 'enrichment_submit',
      error: new WebApiError(400, JSON.stringify({ code })),
    })

    expect(postMessage.mock.calls[0]?.[0].text).toContain(expected)
  })

  it('コンテキスト付きでログに出力する', async () => {
    const error = new Error('boom')

    await notifyHandlerError({
      client,
      slackUserId: 'U12345',
      context: 'enrichment_submit',
      error,
    })

    expect(console.error).toHaveBeenCalledWith(
      '[slack-app] enrichment_submit failed:',
      expect.stringContaining('Error: boom'),
    )
  })

  it('通知自体が失敗しても例外を投げない', async () => {
    postMessage.mockRejectedValue(new Error('channel_not_found'))

    await expect(
      notifyHandlerError({
        client,
        slackUserId: 'U12345',
        context: 'enrichment_submit',
        error: new Error('boom'),
      }),
    ).resolves.toBeUndefined()

    expect(console.error).toHaveBeenCalledTimes(2)
  })
})
