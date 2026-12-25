import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  constructed: [] as Array<{ token: unknown; options: unknown }>,
}))

// 設定が実際の SDK でどう働くか（再試行しない・エラーにトークンが残らない）は
// slack-client-options.test.ts がモックなしで確かめる
vi.mock('@slack/web-api', () => ({
  // クラスのモックは通常の function コンストラクタで定義する
  WebClient: function WebClient(this: Record<string, unknown>, token: unknown, options: unknown) {
    mocks.constructed.push({ token, options })
    this['token'] = token
  },
}))

const originalEnv = process.env

describe('getSlackClient', () => {
  beforeEach(() => {
    vi.resetModules()
    mocks.constructed.length = 0
    process.env = { ...originalEnv, SLACK_BOT_TOKEN: 'xoxb-test-token' }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('SLACK_BOT_TOKEN でクライアントを作る', async () => {
    const { getSlackClient } = await import('./slack')

    getSlackClient()

    expect(mocks.constructed).toHaveLength(1)
    expect(mocks.constructed[0]?.token).toBe('xoxb-test-token')
  })

  it('Slack の遅延でリクエストの応答を止めないよう、再試行せず時間上限を付ける', async () => {
    const { getSlackClient } = await import('./slack')

    getSlackClient()

    // SDK の既定（約 30 分かけて 10 回再試行・レート制限時は待って再試行）のままだと、
    // Slack の障害中は web の API リクエストが返らなくなる
    expect(mocks.constructed[0]?.options).toMatchObject({
      timeout: 10_000,
      retryConfig: { retries: 0 },
      rejectRateLimitedCalls: true,
    })
  })

  it('通信エラーに元のエラー（リクエストヘッダを含む）を付けさせない', async () => {
    const { getSlackClient } = await import('./slack')

    getSlackClient()

    // 既定（true）のままだと、エラーをログに出したときにボットトークンが残る
    expect(mocks.constructed[0]?.options).toMatchObject({
      attachOriginalToWebAPIRequestError: false,
    })
  })

  it('クライアントは一度だけ作って使い回す', async () => {
    const { getSlackClient } = await import('./slack')

    expect(getSlackClient()).toBe(getSlackClient())
    expect(mocks.constructed).toHaveLength(1)
  })

  it('SLACK_BOT_TOKEN が未設定の場合は例外を投げる', async () => {
    delete process.env['SLACK_BOT_TOKEN']
    const { getSlackClient } = await import('./slack')

    expect(() => getSlackClient()).toThrow('SLACK_BOT_TOKEN is not set')
    expect(mocks.constructed).toHaveLength(0)
  })
})
