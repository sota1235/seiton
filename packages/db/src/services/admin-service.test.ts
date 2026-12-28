import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  findFirstCredentials: vi.fn(),
  findFirstLocations: vi.fn(),
  findFirstCredentialAdmins: vi.fn(),
  findFirstLocationAdmins: vi.fn(),
  findFirstIntegrations: vi.fn(),
  insertValues: vi.fn(),
  insert: vi.fn(),
  deleteWhere: vi.fn(),
  deleteFn: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  createId: vi.fn().mockReturnValue('generated-id'),
  userBelongsToOrg: vi.fn().mockResolvedValue(true),
}))

vi.mock('../index', () => ({
  db: {
    query: {
      identityCredentials: { findFirst: mocks.findFirstCredentials },
      identityLocations: { findFirst: mocks.findFirstLocations },
      credentialAdmins: { findFirst: mocks.findFirstCredentialAdmins },
      locationAdmins: { findFirst: mocks.findFirstLocationAdmins },
      integrations: { findFirst: mocks.findFirstIntegrations },
    },
    transaction: (fn: (tx: unknown) => unknown) => fn({ insert: mocks.insert, delete: mocks.deleteFn }),
  },
}))

vi.mock('../schema/identity-credentials', () => ({ identityCredentials: {} }))
vi.mock('../schema/identity-locations', () => ({ identityLocations: {} }))
vi.mock('../schema/credential-admins', () => ({ credentialAdmins: {} }))
vi.mock('../schema/location-admins', () => ({ locationAdmins: {} }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))
vi.mock('./tenant-validation', () => ({ userBelongsToOrg: mocks.userBelongsToOrg }))

import {
  addCredentialAdmin,
  removeCredentialAdmin,
  addLocationAdmin,
  removeLocationAdmin,
  AdminServiceError,
} from './admin-service'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const baseActorParams = {
  organizationId: 'org-1',
  actor: { actorType: 'user' as const, actorId: 'user-1' },
}

describe('addCredentialAdmin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', credentialId: 'sub-1', userId: 'user-2' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
  })

  it('管理者を追加して audit log を記録する', async () => {
    mocks.findFirstCredentials.mockResolvedValue({ id: 'sub-1', organizationId: 'org-1' })
    mocks.findFirstCredentialAdmins.mockResolvedValue(undefined)

    const result = await addCredentialAdmin({
      ...baseActorParams,
      credentialId: 'sub-1',
      userId: 'user-2',
    })

    expect(result).toEqual({ id: 'generated-id', credentialId: 'sub-1', userId: 'user-2' })
    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        action: AUDIT_ACTIONS.CREDENTIAL_ADMIN_ADD,
        resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
        resourceId: 'sub-1',
        after: { userId: 'user-2' },
      }),
      expect.anything(),
    )
  })

  it('Credential が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstCredentials.mockResolvedValue(undefined)

    await expect(addCredentialAdmin({
      ...baseActorParams,
      credentialId: 'sub-999',
      userId: 'user-2',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('既に管理者の場合 ALREADY_ADMIN エラーを投げる', async () => {
    mocks.findFirstCredentials.mockResolvedValue({ id: 'sub-1', organizationId: 'org-1' })
    mocks.findFirstCredentialAdmins.mockResolvedValue({ id: 'admin-1', credentialId: 'sub-1', userId: 'user-2' })

    await expect(addCredentialAdmin({
      ...baseActorParams,
      credentialId: 'sub-1',
      userId: 'user-2',
    })).rejects.toMatchObject({ code: 'ALREADY_ADMIN' })
  })
})

describe('removeCredentialAdmin', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.deleteWhere.mockResolvedValue([])
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
  })

  it('管理者を削除して audit log を記録する', async () => {
    mocks.findFirstCredentials.mockResolvedValue({ id: 'sub-1', organizationId: 'org-1' })
    mocks.findFirstCredentialAdmins.mockResolvedValue({ id: 'admin-1', credentialId: 'sub-1', userId: 'user-2' })

    await removeCredentialAdmin({
      ...baseActorParams,
      credentialId: 'sub-1',
      userId: 'user-2',
    })

    expect(mocks.deleteFn).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CREDENTIAL_ADMIN_REMOVE,
        resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
        resourceId: 'sub-1',
        before: { userId: 'user-2' },
      }),
      expect.anything(),
    )
  })

  it('Credential が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstCredentials.mockResolvedValue(undefined)

    await expect(removeCredentialAdmin({
      ...baseActorParams,
      credentialId: 'sub-999',
      userId: 'user-2',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('管理者が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstCredentials.mockResolvedValue({ id: 'sub-1', organizationId: 'org-1' })
    mocks.findFirstCredentialAdmins.mockResolvedValue(undefined)

    await expect(removeCredentialAdmin({
      ...baseActorParams,
      credentialId: 'sub-1',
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
      expect.anything(),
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
      expect.anything(),
    )
  })

  it.each([
    { status: 'active', removed: false },
    { status: 'error', removed: false },
    { status: 'disconnected', removed: true },
  ])('ラベルから設定された管理者は、接続が $status のとき外せるか: $removed', async ({ status, removed }) => {
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-1', organizationId: 'org-1', integrationId: 'int-1' })
    mocks.findFirstLocationAdmins.mockResolvedValue({ id: 'admin-1', userId: 'user-2', source: 'label' })
    mocks.findFirstIntegrations.mockResolvedValue({ status })

    const result = removeLocationAdmin({ ...baseActorParams, locationId: 'loc-1', userId: 'user-2' })

    if (removed) await expect(result).resolves.toBeUndefined()
    else await expect(result).rejects.toMatchObject({ code: 'MANAGED_BY_LABEL' })
    expect(mocks.deleteFn).toHaveBeenCalledTimes(removed ? 1 : 0)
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

describe('テナント境界の検証', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
  })

  it('addCredentialAdmin: 他組織のユーザーは NOT_FOUND で拒否する', async () => {
    mocks.findFirstCredentials.mockResolvedValue({ id: 'sub-1', organizationId: 'org-1' })
    mocks.userBelongsToOrg.mockResolvedValueOnce(false)

    await expect(addCredentialAdmin({
      ...baseActorParams,
      credentialId: 'sub-1',
      userId: 'user-from-other-org',
    })).rejects.toBeInstanceOf(AdminServiceError)

    expect(mocks.insert).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('addCredentialAdmin: 検証は呼び出し元の organizationId で行われる', async () => {
    mocks.findFirstCredentials.mockResolvedValue({ id: 'sub-1', organizationId: 'org-1' })
    mocks.findFirstCredentialAdmins.mockResolvedValue(undefined)

    await addCredentialAdmin({
      ...baseActorParams,
      credentialId: 'sub-1',
      userId: 'user-2',
    })

    expect(mocks.userBelongsToOrg).toHaveBeenCalledWith('user-2', 'org-1')
  })

  it('addLocationAdmin: 他組織のユーザーは NOT_FOUND で拒否する', async () => {
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-1', organizationId: 'org-1' })
    mocks.userBelongsToOrg.mockResolvedValueOnce(false)

    await expect(addLocationAdmin({
      ...baseActorParams,
      locationId: 'loc-1',
      userId: 'user-from-other-org',
    })).rejects.toBeInstanceOf(AdminServiceError)

    expect(mocks.insert).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('addLocationAdmin: 検証は呼び出し元の organizationId で行われる', async () => {
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-1', organizationId: 'org-1' })
    mocks.findFirstLocationAdmins.mockResolvedValue(undefined)

    await addLocationAdmin({
      ...baseActorParams,
      locationId: 'loc-1',
      userId: 'user-2',
    })

    expect(mocks.userBelongsToOrg).toHaveBeenCalledWith('user-2', 'org-1')
  })
})
