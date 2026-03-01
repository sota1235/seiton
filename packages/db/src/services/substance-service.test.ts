import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  insertValues: vi.fn(),
  insert: vi.fn(),
  updateSet: vi.fn(),
  update: vi.fn(),
  deleteWhere: vi.fn(),
  deleteFn: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  createId: vi.fn().mockReturnValue('generated-id'),
}))

vi.mock('../index', () => ({
  db: {
    query: {
      identitySubstances: { findFirst: mocks.findFirst },
    },
    insert: mocks.insert,
    update: mocks.update,
    delete: mocks.deleteFn,
  },
}))

vi.mock('../schema/identity-substances', () => ({ identitySubstances: {} }))
vi.mock('../schema/nhi-links', () => ({ nhiLinks: {} }))
vi.mock('../schema/risks', () => ({ risks: {} }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))

import { createSubstance, updateSubstance, revokeSubstance, SubstanceServiceError } from './substance-service'

describe('createSubstance', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', serviceName: 'My Service' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
  })

  it('Substance を作成して audit log を記録する', async () => {
    const result = await createSubstance({
      organizationId: 'org-1',
      serviceName: 'My Service',
      keyType: 'pat',
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(result).toEqual({ id: 'generated-id', serviceName: 'My Service' })
    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        action: AUDIT_ACTIONS.SUBSTANCE_CREATE,
        resourceType: RESOURCE_TYPES.IDENTITY_SUBSTANCE,
        resourceId: 'generated-id',
      }),
    )
  })
})

describe('updateSubstance', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'sub-1', serviceName: 'Updated' }])
    const whereMock = vi.fn().mockReturnValue({ returning: returningMock })
    mocks.updateSet.mockReturnValue({ where: whereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  it('Substance が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(
      updateSubstance({
        substanceId: 'sub-1',
        organizationId: 'org-1',
        updates: { serviceName: 'New' },
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toThrow(SubstanceServiceError)
  })

  it('Substance を更新して audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'sub-1',
      serviceName: 'Old',
      keyType: 'pat',
    })

    const result = await updateSubstance({
      substanceId: 'sub-1',
      organizationId: 'org-1',
      updates: { serviceName: 'Updated' },
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(result).toEqual({ id: 'sub-1', serviceName: 'Updated' })
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.SUBSTANCE_UPDATE,
        before: { serviceName: 'Old' },
        after: { serviceName: 'Updated' },
      }),
    )
  })
})

describe('revokeSubstance', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const updateReturningMock = vi.fn().mockResolvedValue([])
    const updateWhereMock = vi.fn().mockReturnValue({ returning: updateReturningMock })
    mocks.updateSet.mockReturnValue({ where: updateWhereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
    mocks.deleteWhere.mockResolvedValue(undefined)
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
  })

  it('Substance が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(
      revokeSubstance({
        substanceId: 'sub-1',
        organizationId: 'org-1',
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toThrow(SubstanceServiceError)
  })

  it('Substance を revoke し、nhiLinks 削除、risks 解決、audit log 記録する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'sub-1',
      status: 'active',
    })

    await revokeSubstance({
      substanceId: 'sub-1',
      organizationId: 'org-1',
      actorType: 'user',
      actorId: 'user-1',
    })

    // update: 1 (substance status) + 1 (risks resolved)
    expect(mocks.update).toHaveBeenCalledTimes(2)
    // delete: 1 (nhiLinks)
    expect(mocks.deleteFn).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.SUBSTANCE_REVOKE,
        before: { status: 'active' },
        after: { status: 'revoked' },
      }),
    )
  })
})
