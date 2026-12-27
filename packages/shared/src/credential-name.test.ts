import { describe, it, expect } from 'vitest'
import { CREDENTIAL_NAME_MAX_LENGTH, toCredentialName } from './credential-name'

describe('toCredentialName', () => {
  it('前後の空白を除いてそのまま返す', () => {
    expect(toCredentialName('  deploy key  ')).toBe('deploy key')
  })

  it('null・undefined・空白のみは null（名前なし）', () => {
    expect(toCredentialName(null)).toBeNull()
    expect(toCredentialName(undefined)).toBeNull()
    expect(toCredentialName('   ')).toBeNull()
  })

  it('上限を超える場合は切り詰める', () => {
    const name = toCredentialName('a'.repeat(CREDENTIAL_NAME_MAX_LENGTH + 10))
    expect(name).toHaveLength(CREDENTIAL_NAME_MAX_LENGTH)
  })
})
