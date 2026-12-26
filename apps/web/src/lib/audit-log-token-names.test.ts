import { beforeEach, describe, expect, it, vi } from 'vitest'

const findMany = vi.hoisted(() => vi.fn())
vi.mock('@seiton/db', () => ({
  db: { query: { apiTokens: { findMany } } },
  apiTokens: { id: 'id', organizationId: 'organizationId' },
}))

import { withApiTokenNames } from './audit-log-token-names'

describe('withApiTokenNames', () => {
  beforeEach(() => vi.clearAllMocks())

  it('トークン ID を名前に置き換える', async () => {
    findMany.mockResolvedValue([{ id: 'tok-1', name: 'laptop' }])

    const result = await withApiTokenNames('org-1', [
      { id: 'a', apiTokenId: 'tok-1' },
      { id: 'b', apiTokenId: null },
      { id: 'c', apiTokenId: 'missing' },
    ])

    expect(result).toEqual([
      { id: 'a', apiTokenName: 'laptop' },
      { id: 'b', apiTokenName: null },
      { id: 'c', apiTokenName: null },
    ])
  })

  it('トークン経由の操作がなければ問い合わせない', async () => {
    await withApiTokenNames('org-1', [{ id: 'a', apiTokenId: null }])
    expect(findMany).not.toHaveBeenCalled()
  })
})
