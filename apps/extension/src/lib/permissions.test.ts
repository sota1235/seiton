import { describe, it, expect, vi } from 'vitest'
import { hasHostPermission, requestHostPermission, requestPromptAccess, type PermissionsApi } from './permissions'

function fakeApi(overrides: Partial<PermissionsApi> = {}): PermissionsApi {
  return {
    contains: vi.fn().mockResolvedValue(false),
    request: vi.fn().mockResolvedValue(true),
    remove: vi.fn().mockResolvedValue(true),
    ...overrides,
  }
}

describe('hasHostPermission', () => {
  it('接続先 Origin のマッチパターンで contains を問い合わせる', async () => {
    const api = fakeApi({ contains: vi.fn().mockResolvedValue(true) })

    await expect(hasHostPermission('https://seiton.example.com/inbox', api)).resolves.toBe(true)
    expect(api.contains).toHaveBeenCalledWith({ origins: ['https://seiton.example.com/*'] })
  })
})

describe('requestHostPermission', () => {
  it('接続先 Origin のマッチパターンで request を呼び、結果を返す', async () => {
    const api = fakeApi({ request: vi.fn().mockResolvedValue(false) })

    await expect(requestHostPermission('http://localhost:3000/', api)).resolves.toBe(false)
    expect(api.request).toHaveBeenCalledWith({ origins: ['http://localhost:3000/*'] })
  })

  it('不正な URL は chrome API を呼ぶ前に弾く', async () => {
    const api = fakeApi()

    await expect(requestHostPermission('not a url', api)).rejects.toThrow()
    expect(api.request).not.toHaveBeenCalled()
  })
})

describe('requestPromptAccess', () => {
  it('SaaS への権限を得る前に cookies 権限を返す', async () => {
    const calls: unknown[] = []
    const api = fakeApi({
      remove: vi.fn(async (p) => (calls.push(p), true)),
      request: vi.fn(async (p) => (calls.push(p), true)),
    })

    await expect(requestPromptAccess(['https://app.notion.com/*'], api)).resolves.toBe(true)
    expect(calls).toEqual([{ permissions: ['cookies'] }, { origins: ['https://app.notion.com/*'] }])
  })
})
