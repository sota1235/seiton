import { describe, it, expect } from 'vitest'
import { deriveCredentialDisplayStatus, isIssuerDead } from './credential-display-status'

describe('isIssuerDead', () => {
  it('null（未取得・手動管理）は死んでいる扱いにしない', () => {
    expect(isIssuerDead(null)).toBe(false)
  })

  it('active は生きている', () => {
    expect(isIssuerDead('active')).toBe(false)
  })

  it('active 以外の値はすべて失効系として扱う', () => {
    for (const status of ['inactive', 'expired', 'archived', 'revoked']) {
      expect(isIssuerDead(status)).toBe(true)
    }
  })
})

describe('deriveCredentialDisplayStatus', () => {
  const base = {
    status: 'active',
    issuerStatus: null,
    issuerMissingSince: null,
    plannedAction: null,
  }

  it('何も該当しなければ稼働中', () => {
    const result = deriveCredentialDisplayStatus(base)
    expect(result.key).toBe('active')
    expect(result.badges).toEqual([])
  })

  it('archived が最優先', () => {
    const result = deriveCredentialDisplayStatus({
      ...base,
      status: 'archived',
      issuerStatus: 'expired',
    })
    expect(result.key).toBe('archived')
    expect(result.badges.map((b) => b.key)).toEqual(['issuer_dead'])
  })

  it('発行元で失効 > 発行元で未確認 > 廃止予定 の優先順', () => {
    const result = deriveCredentialDisplayStatus({
      status: 'active',
      issuerStatus: 'expired',
      issuerMissingSince: new Date('2026-08-01T00:00:00Z'),
      plannedAction: 'revoke',
    })
    expect(result.key).toBe('issuer_dead')
    expect(result.badges.map((b) => b.key)).toEqual(['issuer_missing', 'planned_revoke'])
  })

  it('廃止予定のみなら主表示が廃止予定になる', () => {
    const result = deriveCredentialDisplayStatus({ ...base, plannedAction: 'revoke' })
    expect(result.key).toBe('planned_revoke')
    expect(result.badges).toEqual([])
  })

  it('issuer_status が active なら通常の稼働中', () => {
    const result = deriveCredentialDisplayStatus({ ...base, issuerStatus: 'active' })
    expect(result.key).toBe('active')
  })

  it('文字列の issuerMissingSince（API レスポンス経由）も未確認扱いになる', () => {
    const result = deriveCredentialDisplayStatus({
      ...base,
      issuerMissingSince: '2026-08-01T00:00:00Z',
    })
    expect(result.key).toBe('issuer_missing')
  })
})
