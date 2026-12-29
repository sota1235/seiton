import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EXTERNAL_API_TIMEOUT_MS, fetchJsonWithTimeout } from './external-api'

const fetchMock = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

/** signal が abort されるまで決着しない Promise（応答しない相手の再現） */
function pendingUntilAborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason))
  })
}

describe('fetchJsonWithTimeout', () => {
  it('ヘッダを保ったまま制限時間（AbortSignal）を付けてリクエストし、JSON の本文を返す', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), { status: 200 }),
    )
    const url = new URL('https://api.example.com/v1/items?page=1')

    const { response, body } = await fetchJsonWithTimeout(url, { headers: { accept: 'application/json' } })

    expect(response.status).toBe(200)
    expect(body).toEqual({ ok: true })
    const [calledUrl, init] = fetchMock.mock.calls[0] as [URL, RequestInit]
    expect(calledUrl).toBe(url)
    expect(init.headers).toEqual({ accept: 'application/json' })
    expect(init.signal).toBeInstanceOf(AbortSignal)
  })

  it('JSON でない本文は body: null と読めなかった原因を返し、どう扱うかを呼び出し側に任せる', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>Bad Gateway</html>', { status: 502 }))

    const { response, body, bodyError } = await fetchJsonWithTimeout(new URL('https://api.example.com/v1/items'), {})

    expect(response.status).toBe(502)
    expect(body).toBeNull()
    expect(bodyError).toBeInstanceOf(SyntaxError)
  })

  it('JSON として読めた本文が null でも、読めなかった場合と区別できる', async () => {
    fetchMock.mockResolvedValueOnce(new Response('null', { status: 200 }))

    const result = await fetchJsonWithTimeout(new URL('https://api.example.com/v1/items'), {})

    expect(result.body).toBeNull()
    expect(result).not.toHaveProperty('bodyError')
  })

  it('応答が返らないときは制限時間で打ち切り、宛先の分かるエラーにする', async () => {
    fetchMock.mockImplementationOnce((_url: URL, init: RequestInit) => pendingUntilAborted(init.signal!))

    const error = await fetchJsonWithTimeout(
      new URL('https://api.example.com/v1/accounts/acc-1/tokens?page=2'),
      { headers: { authorization: 'Bearer secret-token' } },
      20,
    ).catch((err: unknown) => err)

    expect(error).toBeInstanceOf(Error)
    const message = (error as Error).message
    expect(message).toBe('Request to api.example.com/v1/accounts/acc-1/tokens timed out after 0.02s')
    // クエリ文字列や認証ヘッダをエラーに含めない
    expect(message).not.toContain('page=2')
    expect(message).not.toContain('secret-token')
  })

  it('本文の受信中に制限時間を超えた場合も、JSON でない応答と混同せずタイムアウトにする', async () => {
    fetchMock.mockImplementationOnce(async (_url: URL, init: RequestInit) => ({
      ok: true,
      status: 200,
      // ヘッダだけ返して本文を流さない相手
      json: () => pendingUntilAborted(init.signal!),
    }))

    await expect(
      fetchJsonWithTimeout(new URL('https://api.example.com/v1/items'), {}, 20),
    ).rejects.toThrow('timed out after 0.02s')
  })

  it('タイムアウト以外の失敗（接続エラー等）はそのまま伝える', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('fetch failed'))

    await expect(
      fetchJsonWithTimeout(new URL('https://api.example.com/v1/items'), {}),
    ).rejects.toThrow('fetch failed')
  })

  it('既定の制限時間は 30 秒', () => {
    expect(EXTERNAL_API_TIMEOUT_MS).toBe(30_000)
  })
})
