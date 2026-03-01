import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  findFirstSubstances: vi.fn(),
  findFirstLocations: vi.fn(),
  findFirstSubstanceAdmins: vi.fn(),
  findFirstLocationAdmins: vi.fn(),
  insertValues: vi.fn(),
  insert: vi.fn(),
  deleteWhere: vi.fn(),
  deleteFn: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  createId: vi.fn().mockReturnValue('generated-id'),
}))

vi.mock('../index', () => ({
  db: {
    query: {
      identitySubstances: { findFirst: mocks.findFirstSubstances },
      identityLocations: { findFirst: mocks.findFirstLocations },
      substanceAdmins: { findFirst: mocks.findFirstSubstanceAdmins },
      locationAdmins: { findFirst: mocks.findFirstLocationAdmins },
    },
    insert: mocks.insert,
    delete: mocks.deleteFn,
  },
}))

vi.mock('../schema/identity-substances', () => ({ identitySubstances: {} }))
vi.mock('../schema/identity-locations', () => ({ identityLocations: {} }))
vi.mock('../schema/substance-admins', () => ({ substanceAdmins: {} }))
vi.mock('../schema/location-admins', () => ({ locationAdmins: {} }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))

import {
  addSubstanceAdmin,
  removeSubstanceAdmin,
  addLocationAdmin,
  removeLocationAdmin,
} from './admin-service'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const baseActorParams = {
  organizationId: 'org-1',
  actorType: 'user' as const,
  actorId: 'user-1',
}

describe('addSubstanceAdmin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', substanceId: 'sub-1', userId: 'user-2' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
  })

  it('管理者を追加して audit log を記録する', async () => {
    mocks.findFirstSubstances.mockResolvedValue({ id: 'sub-1', organizationId: 'org-1' })
    mocks.findFirstSubstanceAdmins.mockResolvedValue(undefined)

    const result = await addSubstanceAdmin({
      ...baseActorParams,
      substanceId: 'sub-1',
      userId: 'user-2',
    })

    expect(result).toEqual({ id: 'generated-id', substanceId: 'sub-1', userId: 'user-2' })
    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        action: AUDIT_ACTIONS.SUBSTANCE_ADMIN_ADD,
        resourceType: RESOURCE_TYPES.IDENTITY_SUBSTANCE,
        resourceId: 'sub-1',
        after: { userId: 'user-2' },
      }),
    )
  })

  it('Substance が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstSubstances.mockResolvedValue(undefined)

    await expect(addSubstanceAdmin({
      ...baseActorParams,
      substanceId: 'sub-999',
      userId: 'user-2',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('既に管理者の場合 ALREADY_ADMIN エラーを投げる', async () => {
    mocks.findFirstSubstances.mockResolvedValue({ id: 'sub-1', organizationId: 'org-1' })
    mocks.findFirstSubstanceAdmins.mockResolvedValue({ id: 'admin-1', substanceId: 'sub-1', userId: 'user-2' })

    await expect(addSubstanceAdmin({
      ...baseActorParams,
      substanceId: 'sub-1',
      userId: 'user-2',
    })).rejects.toMatchObject({ code: 'ALREADY_ADMIN' })
  })
})

describe('removeSubstanceAdmin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.deleteWhere.mockResolvedValue([])
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
  })

  it('管理者を削除して audit log を記録する', async () => {
    mocks.findFirstSubstances.mockResolvedValue({ id: 'sub-1', organizationId: 'org-1' })
    mocks.findFirstSubstanceAdmins.mockResolvedValue({ id: 'admin-1', substanceId: 'sub-1', userId: 'user-2' })

    await removeSubstanceAdmin({
      ...baseActorParams,
      substanceId: 'sub-1',
      userId: 'user-2',
    })

    expect(mocks.deleteFn).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.SUBSTANCE_ADMIN_REMOVE,
        resourceType: RESOURCE_TYPES.IDENTITY_SUBSTANCE,
        resourceId: 'sub-1',
        before: { userId: 'user-2' },
      }),
    )
  })

  it('Substance が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstSubstances.mockResolvedValue(undefined)

    await expect(removeSubstanceAdmin({
      ...baseActorParams,
      substanceId: 'sub-999',
      userId: 'user-2',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('管理者が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstSubstances.mockResolvedValue({ id: 'sub-1', organizationId: 'org-1' })
    mocks.findFirstSubstanceAdmins.mockResolvedValue(undefined)

    await expect(removeSubstanceAdmin({
      ...baseActorParams,
      substanceId: 'sub-1',
      userId: 'user-999',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})

describe('addLocationAdmin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', locationId: 'loc-1', userId: 'user-2' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
  })

  it('管理者を追加して audit log を記録する', async () => {
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-1', organizationId: 'org-1' })
    mocks.findFirstLocationAdmins.mockResolvedValue(undefined)

    const result = await addLocationAdmin({
      ...baseActorParams,
      locationId: 'loc-1',
      userId: 'user-2',
    })

    expect(result).toEqual({ id: 'generated-id', locationId: 'loc-1', userId: 'user-2' })
    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        action: AUDIT_ACTIONS.LOCATION_ADMIN_ADD,
        resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
        resourceId: 'loc-1',
        after: { userId: 'user-2' },
      }),
    )
  })

  it('Location が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstLocations.mockResolvedValue(undefined)

    await expect(addLocationAdmin({
      ...baseActorParams,
      locationId: 'loc-999',
      userId: 'user-2',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('既に管理者の場合 ALREADY_ADMIN エラーを投げる', async () => {
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-1', organizationId: 'org-1' })
    mocks.findFirstLocationAdmins.mockResolvedValue({ id: 'admin-1', locationId: 'loc-1', userId: 'user-2' })

    await expect(addLocationAdmin({
      ...baseActorParams,
      locationId: 'loc-1',
      userId: 'user-2',
    })).rejects.toMatchObject({ code: 'ALREADY_ADMIN' })
  })
})

describe('removeLocationAdmin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.deleteWhere.mockResolvedValue([])
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
  })

  it('管理者を削除して audit log を記録する', async () => {
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-1', organizationId: 'org-1' })
    mocks.findFirstLocationAdmins.mockResolvedValue({ id: 'admin-1', locationId: 'loc-1', userId: 'user-2' })

    await removeLocationAdmin({
      ...baseActorParams,
      locationId: 'loc-1',
      userId: 'user-2',
    })

    expect(mocks.deleteFn).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.LOCATION_ADMIN_REMOVE,
        resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
        resourceId: 'loc-1',
        before: { userId: 'user-2' },
      }),
    )
  })

  it('Location が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstLocations.mockResolvedValue(undefined)

    await expect(removeLocationAdmin({
      ...baseActorParams,
      locationId: 'loc-999',
      userId: 'user-2',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('管理者が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-1', organizationId: 'org-1' })
    mocks.findFirstLocationAdmins.mockResolvedValue(undefined)

    await expect(removeLocationAdmin({
      ...baseActorParams,
      locationId: 'loc-1',
      userId: 'user-999',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
