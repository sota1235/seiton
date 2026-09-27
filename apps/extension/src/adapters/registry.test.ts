import { describe, it, expect } from 'vitest'
import { EXTENSION_SYNC_LIMITS } from '@seiton/shared'
import { adapters, findAdapter } from './registry'

describe('findAdapter', () => {
  it('Notion の My integrations ページに対応するアダプタを返す', () => {
    expect(findAdapter('https://www.notion.so/my-integrations')?.id).toBe('notion')
    expect(findAdapter('https://www.notion.so/my-integrations/internal/abc')?.id).toBe('notion')
    expect(findAdapter('https://app.notion.com/developers/connections')?.id).toBe('notion')
    expect(findAdapter('https://app.notion.com/developers/connections/abc')?.id).toBe('notion')
  })

  it('未対応の URL には null を返す', () => {
    expect(findAdapter('https://www.notion.so/some-workspace-page')).toBeNull()
    expect(findAdapter('https://example.com/my-integrations')).toBeNull()
  })
})

describe('adapters registry', () => {
  it('id / servicePresetName / urlPrefixes が妥当であること', () => {
    const ids = new Set<string>()
    for (const adapter of adapters) {
      expect(adapter.id.length).toBeGreaterThan(0)
      expect(adapter.id.length).toBeLessThanOrEqual(EXTENSION_SYNC_LIMITS.SOURCE)
      expect(ids.has(adapter.id)).toBe(false)
      ids.add(adapter.id)
      expect(adapter.version).toBeGreaterThan(0)
      expect(adapter.servicePresetName.length).toBeGreaterThan(0)
      expect(adapter.urlPrefixes.length).toBeGreaterThan(0)
      for (const prefix of adapter.urlPrefixes) {
        expect(prefix.startsWith('https://')).toBe(true)
      }
    }
  })
})
