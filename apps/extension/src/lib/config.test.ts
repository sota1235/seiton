import { describe, it, expect, vi, beforeEach } from 'vitest'
import { getBaseUrl, setBaseUrl } from './config'
import { InvalidBaseUrlError } from './origin'

const storage = { get: vi.fn(), set: vi.fn().mockResolvedValue(undefined) }

beforeEach(() => {
  storage.get.mockReset()
  storage.set.mockClear()
  vi.stubGlobal('chrome', { storage: { local: storage } })
})

describe('getBaseUrl', () => {
  it('未設定なら既定値を返す', async () => {
    storage.get.mockResolvedValue({})
    await expect(getBaseUrl()).resolves.toBe('http://localhost:3000')
  })

  it('保存済みの Origin をそのまま返す', async () => {
    storage.get.mockResolvedValue({ seitonBaseUrl: 'https://seiton.example.com' })
    await expect(getBaseUrl()).resolves.toBe('https://seiton.example.com')
  })

  it('旧バージョンが保存したパス付きの値は Origin に正規化する', async () => {
    storage.get.mockResolvedValue({ seitonBaseUrl: 'https://seiton.example.com/inbox' })
    await expect(getBaseUrl()).resolves.toBe('https://seiton.example.com')
  })

  it('旧バージョンが保存した不正な値は既定値に戻す', async () => {
    storage.get.mockResolvedValue({ seitonBaseUrl: 'localhost:3000' })
    await expect(getBaseUrl()).resolves.toBe('http://localhost:3000')
  })
})

describe('setBaseUrl', () => {
  it('正規化した Origin を保存して返す', async () => {
    await expect(setBaseUrl(' https://Seiton.example.com/ ')).resolves.toBe('https://seiton.example.com')
    expect(storage.set).toHaveBeenCalledWith({ seitonBaseUrl: 'https://seiton.example.com' })
  })

  it('不正な URL は保存せず InvalidBaseUrlError', async () => {
    await expect(setBaseUrl('not a url')).rejects.toThrow(InvalidBaseUrlError)
    expect(storage.set).not.toHaveBeenCalled()
  })
})
