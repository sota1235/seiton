import { afterEach, describe, it, expect, vi } from 'vitest'
import { SeitonApiClient, ApiError } from './api-client'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const PAYLOAD = {
  source: 'notion',
  adapterVersion: 1,
  servicePresetName: 'Notion',
  candidates: [],
}

describe('SeitonApiClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('既定の fetch を、クライアントを this にせずに呼ぶ', async () => {
    // ブラウザの fetch は、グローバル以外を this にして呼ぶと Illegal invocation を投げる
    const nativeLikeFetch = vi.fn(async function (this: unknown) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation')
      return jsonResponse({ items: [], disappeared: [] })
    })
    vi.stubGlobal('fetch', nativeLikeFetch)

    await expect(new SeitonApiClient('http://localhost:3000').previewSync(PAYLOAD)).resolves.toEqual({
      items: [],
      disappeared: [],
    })
  })

  it('セッション Cookie とクライアント識別ヘッダを付けてリクエストする', async () => {
    const fetchFn = vi.fn().mockResolvedValue(jsonResponse({ items: [], disappeared: [] }))
    const client = new SeitonApiClient('http://localhost:3000', fetchFn)

    await client.previewSync(PAYLOAD)

    expect(fetchFn).toHaveBeenCalledWith(
      'http://localhost:3000/api/extension/sync/preview',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
        headers: expect.objectContaining({
          'x-seiton-client': 'extension',
          'content-type': 'application/json',
        }),
      }),
    )
  })

  it('エラーレスポンスの message / code を ApiError に載せる', async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(jsonResponse({ error: 'not activated', code: 'SERVICE_NOT_ACTIVATED' }, 409))
    const client = new SeitonApiClient('http://localhost:3000', fetchFn)

    await expect(client.previewSync(PAYLOAD)).rejects.toMatchObject({
      name: 'ApiError',
      status: 409,
      code: 'SERVICE_NOT_ACTIVATED',
      message: 'not activated',
    })
  })

  it('リダイレクト（IAP 等の認証ページ）を REDIRECTED の ApiError にする', async () => {
    const fetchFn = vi.fn().mockResolvedValue({ type: 'opaqueredirect', ok: false, status: 0 })
    const client = new SeitonApiClient('https://seiton.example.com', fetchFn)

    await expect(client.getSession()).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      code: 'REDIRECTED',
    })
    expect(fetchFn).toHaveBeenCalledWith(
      'https://seiton.example.com/api/extension/session',
      expect.objectContaining({ redirect: 'manual' }),
    )
  })

  it('ネットワークエラーを status 0 の ApiError にする', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'))
    const client = new SeitonApiClient('http://localhost:3000', fetchFn)

    await expect(client.getSession()).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
      code: 'NETWORK_ERROR',
    })
  })

  it('JSON でないエラーレスポンスはステータスのみで ApiError にする', async () => {
    const fetchFn = vi.fn().mockResolvedValue(new Response('<html>Login</html>', { status: 401 }))
    const client = new SeitonApiClient('http://localhost:3000', fetchFn)

    const err = await client.getSession().catch((e: unknown) => e)

    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).status).toBe(401)
  })
})
