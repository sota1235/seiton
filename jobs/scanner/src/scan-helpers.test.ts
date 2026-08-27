import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => {
  const txReturningMock = vi.fn().mockResolvedValue([])
  const txWhereMock = vi.fn(() => ({ returning: txReturningMock }))
  const txSetMock = vi.fn((_: unknown) => ({ where: txWhereMock }))
  const txUpdateMock = vi.fn(() => ({ set: txSetMock }))
  return { txReturningMock, txWhereMock, txSetMock, txUpdateMock }
})

// DB 接続の副作用を避けるためモックする（テーブル定義のみ参照される）
vi.mock('@seiton/db', () => ({
  identityLocations: {},
}))

import { escapeLikePattern, softDeleteMissingLocations, shouldUpdateLastUsedAt } from './scan-helpers'

describe('escapeLikePattern', () => {
  it('LIKE のメタ文字（_ % \\）をエスケープする', () => {
    expect(escapeLikePattern('api_gateway')).toBe('api\\_gateway')
    expect(escapeLikePattern('100%')).toBe('100\\%')
    expect(escapeLikePattern('a\\b')).toBe('a\\\\b')
  })

  it('メタ文字を含まない値はそのまま返す', () => {
    expect(escapeLikePattern('my-worker')).toBe('my-worker')
    expect(escapeLikePattern('0123456789abcdef')).toBe('0123456789abcdef')
  })
})

describe('softDeleteMissingLocations', () => {
  const tx = { update: mocks.txUpdateMock } as unknown as Parameters<typeof softDeleteMissingLocations>[0]

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.txReturningMock.mockResolvedValue([])
  })

  it('archivedAt / updatedAt を設定して削除件数を返す', async () => {
    mocks.txReturningMock.mockResolvedValue([{ id: 'loc-1' }, { id: 'loc-2' }])

    const deleted = await softDeleteMissingLocations(tx, {
      integrationId: 'int-1',
      seenIdentifiers: ['a', 'b'],
    })

    expect(deleted).toBe(2)
    expect(mocks.txUpdateMock).toHaveBeenCalledTimes(1)
    expect(mocks.txSetMock).toHaveBeenCalledWith({
      archivedAt: expect.any(Date),
      updatedAt: expect.any(Date),
    })
  })

  it('seenIdentifiers が空でも UPDATE を実行する（全件検出されなかった扱い）', async () => {
    mocks.txReturningMock.mockResolvedValue([{ id: 'loc-1' }])

    const deleted = await softDeleteMissingLocations(tx, {
      integrationId: 'int-1',
      seenIdentifiers: [],
    })

    expect(deleted).toBe(1)
    expect(mocks.txUpdateMock).toHaveBeenCalledTimes(1)
  })
})

describe('shouldUpdateLastUsedAt', () => {
  const older = new Date('2026-07-01T00:00:00Z')
  const newer = new Date('2026-08-01T00:00:00Z')

  it('取得できなかった場合は既存の値を消さない', () => {
    expect(shouldUpdateLastUsedAt(older, null)).toBe(false)
    expect(shouldUpdateLastUsedAt(null, null)).toBe(false)
  })

  it('既存が未設定なら書き込む', () => {
    expect(shouldUpdateLastUsedAt(null, newer)).toBe(true)
  })

  it('前進する場合のみ書き込む', () => {
    expect(shouldUpdateLastUsedAt(older, newer)).toBe(true)
    expect(shouldUpdateLastUsedAt(newer, older)).toBe(false)
    expect(shouldUpdateLastUsedAt(newer, new Date(newer))).toBe(false)
  })
})
