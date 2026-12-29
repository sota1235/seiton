import { describe, expect, it } from 'vitest'
import { integrationsPathOf } from './integrations-path'

describe('integrationsPathOf', () => {
  it('スキャンする接続は /integrations に戻る', () => {
    expect(integrationsPathOf('github')).toBe('/integrations')
  })

  it('Issue 用の接続は「Issue 連携」のタブに戻る', () => {
    expect(integrationsPathOf('github_issues')).toBe('/integrations/issues')
  })
})
