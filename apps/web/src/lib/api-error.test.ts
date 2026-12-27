import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { apiErrorMessage, mutateOrAlert } from './api-error'

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 400,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('apiErrorMessage', () => {
  it('error が文字列ならそのまま返す', async () => {
    const res = jsonResponse({ error: '同じ識別子の location が既に存在します' })

    await expect(apiErrorMessage(res, 'fallback')).resolves.toBe(
      '同じ識別子の location が既に存在します',
    )
  })

  it('error が Zod のバリデーションエラーなら fallback を返す', async () => {
    const res = jsonResponse({ error: { fieldErrors: { identifier: ['Required'] }, formErrors: [] } })

    await expect(apiErrorMessage(res, 'fallback')).resolves.toBe('fallback')
  })

  it('error を持たない場合は fallback を返す', async () => {
    await expect(apiErrorMessage(jsonResponse({}), 'fallback')).resolves.toBe('fallback')
  })

  it('JSON でないボディでも fallback を返す', async () => {
    const res = new Response('<html>500</html>', { status: 500 })

    await expect(apiErrorMessage(res, 'fallback')).resolves.toBe('fallback')
  })
})

describe('mutateOrAlert', () => {
  const fetchMock = vi.fn()
  const alertMock = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('alert', alertMock)
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('json を指定すると Content-Type と JSON ボディを付けて送信し、成功時は Response を返す', async () => {
    const res = new Response('{"ok":true}', { status: 201 })
    fetchMock.mockResolvedValue(res)

    const result = await mutateOrAlert('/api/teams', { method: 'POST', json: { name: 'x' } }, 'fallback')

    expect(result).toBe(res)
    expect(fetchMock).toHaveBeenCalledWith('/api/teams', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'x' }),
    })
    expect(alertMock).not.toHaveBeenCalled()
  })

  it('json を省略した場合は init をそのまま渡す', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }))

    await mutateOrAlert('/api/teams/t1', { method: 'DELETE' }, 'fallback')

    expect(fetchMock).toHaveBeenCalledWith('/api/teams/t1', { method: 'DELETE' })
  })

  it('ok でない場合はサーバーのメッセージを alert し null を返す', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: '同名のチームが既に存在します' }))

    const result = await mutateOrAlert('/api/teams', { method: 'POST', json: {} }, 'fallback')

    expect(result).toBeNull()
    expect(alertMock).toHaveBeenCalledWith('同名のチームが既に存在します')
  })

  it('サーバーのメッセージがなければ fallback を alert する', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: { fieldErrors: {}, formErrors: [] } }))

    await mutateOrAlert('/api/teams', { method: 'POST', json: {} }, 'チームの作成に失敗しました')

    expect(alertMock).toHaveBeenCalledWith('チームの作成に失敗しました')
  })

  it('fetch 自体が失敗した場合は、ブラウザのメッセージではなく fallback を alert し null を返す', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))

    const result = await mutateOrAlert('/api/teams', { method: 'POST', json: {} }, 'fallback')

    expect(result).toBeNull()
    expect(alertMock).toHaveBeenCalledWith('fallback')
  })
})
