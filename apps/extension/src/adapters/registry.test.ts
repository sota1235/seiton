import { describe, it, expect } from 'vitest'
import { EXTENSION_SYNC_LIMITS } from '@seiton/shared'
import { adapters, findAdapter } from './registry'

describe('findAdapter', () => {
  it('一覧ページに対応するアダプタを返す', () => {
    expect(findAdapter('https://www.notion.so/my-integrations')?.id).toBe('notion')
    expect(findAdapter('https://app.notion.com/developers/connections/?spaceId=1#top')?.id).toBe('notion')
  })

  it('詳細ページでは null を返す（1 件しか出ないため、残りを「消失」と誤判定する）', () => {
    expect(findAdapter('https://app.notion.com/developers/connections/abc')).toBeNull()
    expect(findAdapter('https://www.notion.so/my-integrations/internal/abc')).toBeNull()
  })

  it('未対応の URL には null を返す', () => {
    expect(findAdapter('not a url')).toBeNull()
    expect(findAdapter('https://www.notion.so/some-workspace-page')).toBeNull()
    expect(findAdapter('https://example.com/my-integrations')).toBeNull()
  })
})

describe('adapters registry', () => {
  it('id / servicePresetName / listPages が妥当であること', () => {
    const ids = new Set<string>()
    for (const adapter of adapters) {
      expect(adapter.id.length).toBeGreaterThan(0)
      expect(adapter.id.length).toBeLessThanOrEqual(EXTENSION_SYNC_LIMITS.SOURCE)
      expect(ids.has(adapter.id)).toBe(false)
      ids.add(adapter.id)
      expect(adapter.version).toBeGreaterThan(0)
      expect(adapter.servicePresetName.length).toBeGreaterThan(0)
      expect(adapter.listPages.length).toBeGreaterThan(0)
      for (const page of adapter.listPages) {
        expect(findAdapter(page)).toBe(adapter)
        expect(page.startsWith('https://')).toBe(true)
      }
    }
  })
})
