import { describe, expect, it } from 'vitest'
import { isActiveNavPath } from './nav'

describe('isActiveNavPath', () => {
  it('完全一致でアクティブになる', () => {
    expect(isActiveNavPath('/docs/integrations/github', '/docs/integrations/github')).toBe(true)
    expect(isActiveNavPath('/inbox', '/inbox')).toBe(true)
  })

  it('配下のページでも親リンクがアクティブになる', () => {
    expect(isActiveNavPath('/docs/integrations/github/advanced', '/docs/integrations/github')).toBe(
      true,
    )
    expect(isActiveNavPath('/settings/services/presets', '/settings/services')).toBe(true)
  })

  it('末尾スラッシュの差異を無視する', () => {
    expect(isActiveNavPath('/docs/integrations/github/', '/docs/integrations/github')).toBe(true)
    expect(isActiveNavPath('/docs/integrations/github', '/docs/integrations/github/')).toBe(true)
  })

  it('別ページや部分文字列一致ではアクティブにならない', () => {
    expect(isActiveNavPath('/docs/integrations/github', '/docs/integrations/google-cloud')).toBe(
      false,
    )
    // セグメント境界を跨ぐ前方一致は不可（/inbox-archive は /inbox の配下ではない）
    expect(isActiveNavPath('/inbox-archive', '/inbox')).toBe(false)
    expect(isActiveNavPath('/docs', '/docs/integrations/github')).toBe(false)
  })
})
