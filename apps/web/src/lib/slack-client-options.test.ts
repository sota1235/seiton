import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { inspect } from 'node:util'
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { LogLevel, WebClient } from '@slack/web-api'
import { SLACK_CLIENT_OPTIONS } from './slack'

/**
 * Slack クライアントの設定が、実際の SDK でどう働くかを確かめる。
 *
 * SDK をモックせず、Slack の代わりにローカルの HTTP サーバーへ向けて呼ぶ
 * （`slackApiUrl` だけをテスト用に差し替える）。SDK を更新して既定の挙動が
 * 変わった場合にも検出できる。
 */

const TOKEN = 'xoxb-test-token-must-not-appear-in-logs'

type Mode = 'drop' | 'hang' | 'ratelimited' | 'error500'

describe('SLACK_CLIENT_OPTIONS（実際の SDK での挙動）', () => {
  let server: http.Server
  let baseUrl: string
  let mode: Mode = 'drop'
  let requestCount = 0

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      requestCount += 1
      req.resume()
      if (mode === 'drop') {
        req.socket.destroy()
      } else if (mode === 'ratelimited') {
        res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '30' })
        res.end(JSON.stringify({ ok: false, error: 'ratelimited' }))
      } else if (mode === 'error500') {
        res.writeHead(500, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: 'internal_error' }))
      }
      // hang: 応答しない
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/`
  })

  afterAll(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  })

  beforeEach(() => {
    requestCount = 0
  })

  function client(overrides: { timeout?: number } = {}) {
    return new WebClient(TOKEN, {
      ...SLACK_CLIENT_OPTIONS,
      ...overrides,
      slackApiUrl: baseUrl,
      // SDK 自身の警告ログでテスト出力を埋めない
      logLevel: LogLevel.ERROR,
    })
  }

  async function failureOf(promise: Promise<unknown>): Promise<Error & { code?: string }> {
    const result = await promise.then(
      () => null,
      (err: unknown) => err,
    )
    expect(result).toBeInstanceOf(Error)
    return result as Error & { code?: string }
  }

  /** console.error(err) と同じく、入れ子のオブジェクトをすべて展開した文字列 */
  function logged(err: unknown): string {
    return inspect(err, { depth: Infinity, showHidden: true })
  }

  it('接続が切れたときのエラーに、ボットトークンが含まれない', async () => {
    mode = 'drop'

    const err = await failureOf(client().chat.postMessage({ channel: 'U012ABCDEF', text: 'x' }))

    expect(err.code).toBe('slack_webapi_request_error')
    expect(logged(err)).not.toContain(TOKEN)
    expect(err).not.toHaveProperty('original')
  })

  it('タイムアウトしたときのエラーに、ボットトークンが含まれない', async () => {
    mode = 'hang'

    // 待ち時間だけテスト用に短くする（既定は 10 秒）
    const err = await failureOf(client({ timeout: 200 }).users.info({ user: 'U012ABCDEF' }))

    expect(err.code).toBe('slack_webapi_request_error')
    expect(err.message).toContain('timeout')
    expect(logged(err)).not.toContain(TOKEN)
  })

  it('Slack がエラーを返したときのエラーにも、ボットトークンが含まれない', async () => {
    mode = 'error500'

    const err = await failureOf(client().chat.postMessage({ channel: 'U012ABCDEF', text: 'x' }))

    expect(err.code).toBe('slack_webapi_http_error')
    expect(logged(err)).not.toContain(TOKEN)
  })

  it.each<[string, Mode]>([
    ['接続が切れた', 'drop'],
    ['Slack が 500 を返した', 'error500'],
    ['Slack がレート制限を返した', 'ratelimited'],
  ])('%sとき、再試行しない', async (_label, failureMode) => {
    mode = failureMode

    await failureOf(client().chat.postMessage({ channel: 'U012ABCDEF', text: 'x' }))

    expect(requestCount).toBe(1)
  })

  it('レート制限時は Retry-After を待たずに失敗する', async () => {
    mode = 'ratelimited'
    const startedAt = Date.now()

    const err = await failureOf(client().chat.postMessage({ channel: 'U012ABCDEF', text: 'x' }))

    expect(err.code).toBe('slack_webapi_rate_limited_error')
    // サーバーは 30 秒後の再試行を指示している
    expect(Date.now() - startedAt).toBeLessThan(5_000)
  })

  it('応答を待つ上限は 10 秒', () => {
    expect(SLACK_CLIENT_OPTIONS.timeout).toBe(10_000)
  })
})
