import { describe, it, expect } from 'vitest'
import { apiErrorMessage } from './api-error'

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
