import { describe, expect, it } from 'vitest'
import { normalizeAnthropicFederationRuleId, normalizeAnthropicOrganizationId } from './anthropic-workload-identity'

describe('normalizeAnthropicOrganizationId', () => {
  it('前後の空白を落とし、小文字にそろえる', () => {
    expect(normalizeAnthropicOrganizationId(' 12345678-90AB-CDEF-1234-567890ABCDEF\n')).toBe('12345678-90ab-cdef-1234-567890abcdef')
  })

  it.each(['', 'org_123', '1234567890abcdef1234567890abcdef', `sk-ant-admin01-${'A'.repeat(60)}`, null, 1])(
    '%s は受け付けない',
    (input) => expect(normalizeAnthropicOrganizationId(input)).toBeNull(),
  )
})

describe('normalizeAnthropicFederationRuleId', () => {
  it('前後の空白を落とす', () => {
    expect(normalizeAnthropicFederationRuleId(' fdrl_01AbCdEfGhIjKlMnOpQrStUv ')).toBe('fdrl_01AbCdEfGhIjKlMnOpQrStUv')
  })

  it.each(['', 'fdrl_', 'svac_01Ab', 'fdrl_01 Ab', `fdrl_${'a'.repeat(100)}`, undefined, 1])(
    '%s は受け付けない',
    (input) => expect(normalizeAnthropicFederationRuleId(input)).toBeNull(),
  )
})
