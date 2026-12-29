import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  selectResults: [] as unknown[][],
  forUpdate: vi.fn(),
  insertValues: vi.fn().mockResolvedValue(undefined),
  updateSet: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../index', () => {
  // `.where()` の結果を直接 await する場合と `.for('update')` を続ける場合の両方に対応する
  const select = () => ({
    from: () => ({
      where: () => {
        const rows = Promise.resolve(mocks.selectResults.shift() ?? [])
        return Object.assign(rows, {
          for: (mode: string) => {
            mocks.forUpdate(mode)
            return rows
          },
        })
      },
    }),
  })
  const update = () => ({
    set: (values: unknown) => {
      const result = mocks.updateSet(values)
      return { where: () => result ?? Promise.resolve() }
    },
  })
  const tx = { select, update, insert: () => ({ values: mocks.insertValues }) }
  return {
    db: {
      ...tx,
      query: { apiTokens: { findFirst: mocks.findFirst } },
      transaction: (fn: (t: unknown) => Promise<unknown>) => fn(tx),
    },
  }
})
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))

import { authenticateApiToken, createApiToken, revokeApiToken } from './api-token-service'

const actor = { actorType: 'user' as const, actorId: 'user-1' }
const VALUE = `seiton_pat_${'a'.repeat(43)}`
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

beforeEach(() => {
  vi.clearAllMocks()
  mocks.updateSet.mockReset()
  mocks.selectResults.length = 0
})

describe('createApiToken', () => {
  const params = { organizationId: 'org-1', name: 'laptop', scope: 'read' as const, expiresInDays: 90, actor }

  it('値はハッシュだけを保存し、平文は戻り値にのみ含める', async () => {
    mocks.selectResults.push([{ id: 'user-1' }], [])

    const { token, value } = await createApiToken(params)

    expect(value).toMatch(/^seiton_pat_[A-Za-z0-9_-]{43}$/)
    const inserted = mocks.insertValues.mock.calls[0]![0]
    expect(inserted).toMatchObject({
      organizationId: 'org-1',
      userId: 'user-1',
      tokenHash: sha256(value),
      identifierHint: value.slice(-4),
      scope: 'read',
    })
    expect(JSON.stringify([inserted, token, mocks.createAuditLog.mock.calls])).not.toContain(value)
    expect(token).not.toHaveProperty('tokenHash')
    expect(token.expiresAt.getTime() - token.createdAt.getTime()).toBe(90 * 86_400_000)
    expect(mocks.forUpdate).toHaveBeenCalledWith('update')
    expect(mocks.createAuditLog.mock.calls[0]![0]).toMatchObject({ action: 'api_token.create', actor })
  })

  it('有効なトークンが 10 個あれば LIMIT_EXCEEDED', async () => {
    mocks.selectResults.push([{ id: 'user-1' }], Array.from({ length: 10 }, (_, i) => ({ id: `t${i}` })))

    await expect(createApiToken(params)).rejects.toMatchObject({ code: 'LIMIT_EXCEEDED' })
    expect(mocks.insertValues).not.toHaveBeenCalled()
  })

  it('組織に属さないユーザーでは発行できない', async () => {
    mocks.selectResults.push([])

    await expect(createApiToken(params)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('revokeApiToken', () => {
  const params = { tokenId: 'tok-1', organizationId: 'org-1', requesterRole: 'member' as const, actor }
  const row = { userId: 'user-1', name: 'laptop', revokedAt: null }

  it('自分のトークンを失効し、監査ログを残す', async () => {
    mocks.selectResults.push([row])
    await revokeApiToken(params)

    expect(mocks.updateSet).toHaveBeenCalledWith(expect.objectContaining({ revokedAt: expect.any(Date) }))
    expect(mocks.createAuditLog.mock.calls[0]![0]).toMatchObject({ action: 'api_token.revoke', resourceId: 'tok-1' })
  })

  it('member は他人のトークンを失効できない（NOT_FOUND）', async () => {
    mocks.selectResults.push([{ ...row, userId: 'user-2' }])

    await expect(revokeApiToken(params)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(mocks.updateSet).not.toHaveBeenCalled()
  })

  it('admin は他人のトークンも失効できる', async () => {
    mocks.selectResults.push([{ ...row, userId: 'user-2' }])
    await revokeApiToken({ ...params, requesterRole: 'admin' })

    expect(mocks.updateSet).toHaveBeenCalled()
  })

  it('失効済みなら何もしない', async () => {
    mocks.selectResults.push([{ ...row, revokedAt: new Date() }])
    await revokeApiToken(params)

    expect(mocks.updateSet).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })
})

describe('authenticateApiToken', () => {
  const row = {
    id: 'tok-1',
    organizationId: 'org-1',
    userId: 'user-1',
    name: 'laptop',
    tokenHash: sha256(VALUE),
    scope: 'read',
    expiresAt: new Date(Date.now() + 86_400_000),
    revokedAt: null,
    lastUsedAt: null,
  }

  it('有効なトークンの所有者・スコープを返し、最終使用日時を更新する', async () => {
    mocks.findFirst.mockResolvedValue(row)

    const result = await authenticateApiToken(VALUE)

    expect(result).toMatchObject({ ok: true, token: { id: 'tok-1', userId: 'user-1', scope: 'read' } })
    expect(JSON.stringify(result)).not.toContain(row.tokenHash)
    expect(mocks.updateSet).toHaveBeenCalledWith({ lastUsedAt: expect.any(Date) })
  })

  it('5 分以内に使われていれば最終使用日時を更新しない', async () => {
    mocks.findFirst.mockResolvedValue({ ...row, lastUsedAt: new Date(Date.now() - 60_000) })
    await authenticateApiToken(VALUE)

    expect(mocks.updateSet).not.toHaveBeenCalled()
  })

  it('最終使用日時の更新に失敗しても認証は通す', async () => {
    vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    mocks.findFirst.mockResolvedValue(row)
    mocks.updateSet.mockReturnValueOnce(Promise.reject(new Error('db down')))

    await expect(authenticateApiToken(VALUE)).resolves.toMatchObject({ ok: true })
  })

  it('形式が不正なら DB を引かずに TOKEN_INVALID', async () => {
    await expect(authenticateApiToken('seiton_pat_short')).resolves.toEqual({ ok: false, code: 'TOKEN_INVALID' })
    expect(mocks.findFirst).not.toHaveBeenCalled()
  })

  it.each([
    ['存在しない', undefined, 'TOKEN_INVALID'],
    ['失効済み', { ...row, revokedAt: new Date() }, 'TOKEN_REVOKED'],
    ['アクセストークンの期限が切れた', { ...row, accessExpiresAt: new Date(Date.now() - 1) }, 'TOKEN_EXPIRED'],
    ['期限切れ', { ...row, expiresAt: new Date(Date.now() - 1) }, 'TOKEN_EXPIRED'],
  ])('%sトークンは拒否する', async (_label, found, code) => {
    mocks.findFirst.mockResolvedValue(found)

    await expect(authenticateApiToken(VALUE)).resolves.toEqual({ ok: false, code })
    expect(mocks.updateSet).not.toHaveBeenCalled()
  })
})
