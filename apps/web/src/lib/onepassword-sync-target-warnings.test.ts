import { describe, expect, it } from 'vitest'
import { deriveOnePasswordSyncTargetWarnings } from './onepassword-sync-target-warnings'

const t0 = new Date('2026-08-01T00:00:00Z')
const t1 = new Date('2026-08-02T00:00:00Z')

describe('deriveOnePasswordSyncTargetWarnings', () => {
  it('タグ付きで検出済み（同一時刻）なら警告なし', () => {
    expect(
      deriveOnePasswordSyncTargetWarnings({ lastSeenAt: t1, lastTaggedAt: t1, missingSince: null }),
    ).toEqual({ notFound: false, tagMissing: false })
  })

  it('直近の検出がタグなしなら tagMissing', () => {
    expect(
      deriveOnePasswordSyncTargetWarnings({ lastSeenAt: t1, lastTaggedAt: t0, missingSince: null }),
    ).toEqual({ notFound: false, tagMissing: true })
  })

  it('一度もタグ付きで検出されていない場合も tagMissing', () => {
    expect(
      deriveOnePasswordSyncTargetWarnings({ lastSeenAt: t1, lastTaggedAt: null, missingSince: null }),
    ).toEqual({ notFound: false, tagMissing: true })
  })

  it('missing_since がセットされていれば notFound（tagMissing は出さない）', () => {
    expect(
      deriveOnePasswordSyncTargetWarnings({ lastSeenAt: t0, lastTaggedAt: t0, missingSince: t1 }),
    ).toEqual({ notFound: true, tagMissing: false })
  })

  it('未スキャン（lastSeenAt なし）は警告なし', () => {
    expect(
      deriveOnePasswordSyncTargetWarnings({ lastSeenAt: null, lastTaggedAt: null, missingSince: null }),
    ).toEqual({ notFound: false, tagMissing: false })
  })
})
