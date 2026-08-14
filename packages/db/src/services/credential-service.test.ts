import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findFirstLocations: vi.fn(),
  findFirstIntegrations: vi.fn(),
  findFirstNhiLinks: vi.fn(),
  insertValues: vi.fn(),
  insert: vi.fn(),
  updateSet: vi.fn(),
  update: vi.fn(),
  deleteWhere: vi.fn(),
  deleteFn: vi.fn(),
  transaction: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  createId: vi.fn().mockReturnValue('generated-id'),
  validateServiceKeyTypeBelongsToOrg: vi.fn().mockResolvedValue(undefined),
  validateLocationServiceTypeBelongsToOrg: vi.fn().mockResolvedValue(undefined),
  teamBelongsToOrg: vi.fn().mockResolvedValue(true),
  usersBelongToOrg: vi.fn().mockResolvedValue(true),
}))

vi.mock('../index', () => ({
  db: {
    query: {
      identityCredentials: { findFirst: mocks.findFirst },
      identityLocations: { findFirst: mocks.findFirstLocations },
      integrations: { findFirst: mocks.findFirstIntegrations },
      nhiLinks: { findFirst: mocks.findFirstNhiLinks },
    },
    insert: mocks.insert,
    update: mocks.update,
    delete: mocks.deleteFn,
    transaction: mocks.transaction,
  },
}))

vi.mock('./service-config-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./service-config-service')>()
  return {
    ...actual,
    validateServiceKeyTypeBelongsToOrg: mocks.validateServiceKeyTypeBelongsToOrg,
    validateLocationServiceTypeBelongsToOrg: mocks.validateLocationServiceTypeBelongsToOrg,
  }
})
vi.mock('../schema/identity-credentials', () => ({ identityCredentials: {} }))
vi.mock('../schema/credential-admins', () => ({ credentialAdmins: {} }))
vi.mock('../schema/location-admins', () => ({ locationAdmins: {} }))
vi.mock('../schema/identity-locations', () => ({ identityLocations: {} }))
vi.mock('../schema/integrations', () => ({ integrations: {} }))
vi.mock('../schema/nhi-links', () => ({ nhiLinks: {} }))
vi.mock('./tenant-validation', () => ({
  teamBelongsToOrg: mocks.teamBelongsToOrg,
  usersBelongToOrg: mocks.usersBelongToOrg,
}))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))

import { createCredential, updateCredential, revokeCredential, linkLocationToCredential, unlinkLocationFromCredential, createManualLocation, createManualLocationForCredential, CredentialServiceError } from './credential-service'
import { ServiceConfigError } from './service-config-service'

describe('createCredential', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', serviceId: 'svc-1' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = { insert: mocks.insert }
      return fn(tx)
    })
    mocks.usersBelongToOrg.mockResolvedValue(true)
  })

  it('Credential を作成して audit log を記録する', async () => {
    const result = await createCredential({
      organizationId: 'org-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      createdByUserId: 'user-1',
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(result).toEqual({ id: 'generated-id', serviceId: 'svc-1' })
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        action: AUDIT_ACTIONS.CREDENTIAL_CREATE,
        resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
        resourceId: 'generated-id',
      }),
      expect.anything(),
    )
  })

  it('adminUserIds 未指定なら作成者を管理者に登録する', async () => {
    await createCredential({
      organizationId: 'org-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      createdByUserId: 'user-1',
      actorType: 'user',
      actorId: 'user-1',
    })

    // Credential 本体 + 管理者の 2 回 INSERT される
    expect(mocks.insert).toHaveBeenCalledTimes(2)
    expect(mocks.insertValues).toHaveBeenCalledWith([
      { id: 'generated-id', credentialId: 'generated-id', userId: 'user-1' },
    ])
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        after: expect.objectContaining({ adminUserIds: ['user-1'] }),
      }),
      expect.anything(),
    )
  })

  it('adminUserIds 指定時はそのユーザーを管理者に登録する', async () => {
    await createCredential({
      organizationId: 'org-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      adminUserIds: ['user-2', 'user-3', 'user-2'],
      createdByUserId: 'user-1',
      actorType: 'user',
      actorId: 'user-1',
    })

    // 重複は除去され、作成者は自動追加されない
    expect(mocks.insertValues).toHaveBeenCalledWith([
      { id: 'generated-id', credentialId: 'generated-id', userId: 'user-2' },
      { id: 'generated-id', credentialId: 'generated-id', userId: 'user-3' },
    ])
  })

  it('adminUserIds が空配列なら管理者を登録しない', async () => {
    await createCredential({
      organizationId: 'org-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      adminUserIds: [],
      createdByUserId: 'user-1',
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(mocks.insert).toHaveBeenCalledTimes(1)
  })

  it('他組織のユーザーを管理者に指定すると INVALID_ADMIN で拒否する', async () => {
    mocks.usersBelongToOrg.mockResolvedValue(false)

    await expect(
      createCredential({
        organizationId: 'org-1',
        serviceId: 'svc-1',
        keyTypeId: 'kt-1',
        adminUserIds: ['user-from-other-org'],
        createdByUserId: 'user-1',
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_ADMIN' })

    expect(mocks.insert).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })
})

describe('updateCredential', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'cred-1', serviceId: 'svc-2' }])
    const whereMock = vi.fn().mockReturnValue({ returning: returningMock })
    mocks.updateSet.mockReturnValue({ where: whereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  it('Credential が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(
      updateCredential({
        credentialId: 'cred-1',
        organizationId: 'org-1',
        updates: { serviceId: 'svc-2' },
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toThrow(CredentialServiceError)
  })

  it('Credential を更新して audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
    })

    const result = await updateCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      updates: { serviceId: 'svc-2' },
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(result).toEqual({ id: 'cred-1', serviceId: 'svc-2' })
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
        before: { serviceId: 'svc-1' },
        after: { serviceId: 'svc-2' },
      }),
    )
  })

  it('lastRotatedAt を更新して audit log を記録する', async () => {
    const oldDate = new Date('2024-01-01T00:00:00Z')
    const newDate = new Date('2025-06-15T00:00:00Z')
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      serviceId: 'svc-1',
      lastRotatedAt: oldDate,
    })

    const result = await updateCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      updates: { lastRotatedAt: newDate },
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(result).toEqual({ id: 'cred-1', serviceId: 'svc-2' })
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
        before: { lastRotatedAt: oldDate },
        after: { lastRotatedAt: newDate },
      }),
    )
  })

  it('lastRotatedAt を null にクリアして audit log を記録する', async () => {
    const oldDate = new Date('2024-01-01T00:00:00Z')
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      serviceId: 'svc-1',
      lastRotatedAt: oldDate,
    })

    const result = await updateCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      updates: { lastRotatedAt: null },
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(result).toEqual({ id: 'cred-1', serviceId: 'svc-2' })
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
        before: { lastRotatedAt: oldDate },
        after: { lastRotatedAt: null },
      }),
    )
  })
})

describe('revokeCredential', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const updateReturningMock = vi.fn().mockResolvedValue([])
    const updateWhereMock = vi.fn().mockReturnValue({ returning: updateReturningMock })
    mocks.updateSet.mockReturnValue({ where: updateWhereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
    mocks.deleteWhere.mockResolvedValue(undefined)
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
  })

  it('Credential が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(
      revokeCredential({
        credentialId: 'cred-1',
        organizationId: 'org-1',
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toThrow(CredentialServiceError)
  })

  it('Credential を revoke し、nhiLinks 削除、audit log 記録する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      status: 'active',
    })

    await revokeCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      actorType: 'user',
      actorId: 'user-1',
    })

    // update: 1 (credential status)
    expect(mocks.update).toHaveBeenCalledTimes(1)
    // delete: 1 (nhiLinks)
    expect(mocks.deleteFn).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CREDENTIAL_REVOKE,
        before: { status: 'active' },
        after: { status: 'revoked' },
      }),
    )
  })
})

describe('linkLocationToCredential', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.insertValues.mockReturnValue({ returning: vi.fn().mockResolvedValue([]) })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
  })

  it('Credential が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(
      linkLocationToCredential({
        credentialId: 'cred-1',
        locationId: 'loc-1',
        organizationId: 'org-1',
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toThrow(CredentialServiceError)
  })

  it('Location が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'cred-1', organizationId: 'org-1' })
    mocks.findFirstLocations.mockResolvedValue(undefined)

    await expect(
      linkLocationToCredential({
        credentialId: 'cred-1',
        locationId: 'loc-1',
        organizationId: 'org-1',
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toThrow(CredentialServiceError)
  })

  it('既にリンク済みの場合 ALREADY_LINKED エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'cred-1', organizationId: 'org-1' })
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-1', organizationId: 'org-1' })
    mocks.findFirstNhiLinks.mockResolvedValue({ id: 'link-1' })

    await expect(
      linkLocationToCredential({
        credentialId: 'cred-1',
        locationId: 'loc-1',
        organizationId: 'org-1',
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toThrow(CredentialServiceError)
  })

  it('nhiLink を作成して audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'cred-1', organizationId: 'org-1' })
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-1', organizationId: 'org-1' })
    mocks.findFirstNhiLinks.mockResolvedValue(undefined)

    await linkLocationToCredential({
      credentialId: 'cred-1',
      locationId: 'loc-1',
      organizationId: 'org-1',
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        action: AUDIT_ACTIONS.NHI_LINK_CREATE,
        resourceType: RESOURCE_TYPES.NHI_LINK,
        after: {
          credentialId: 'cred-1',
          locationId: 'loc-1',
        },
      }),
    )
  })
})

describe('unlinkLocationFromCredential', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.deleteWhere.mockResolvedValue(undefined)
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
  })

  it('Credential が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(
      unlinkLocationFromCredential({
        credentialId: 'cred-1',
        locationId: 'loc-1',
        organizationId: 'org-1',
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toThrow(CredentialServiceError)
  })

  it('nhiLink が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'cred-1', organizationId: 'org-1' })
    mocks.findFirstNhiLinks.mockResolvedValue(undefined)

    await expect(
      unlinkLocationFromCredential({
        credentialId: 'cred-1',
        locationId: 'loc-1',
        organizationId: 'org-1',
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toThrow(CredentialServiceError)
  })

  it('nhiLink を削除して audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'cred-1', organizationId: 'org-1' })
    mocks.findFirstNhiLinks.mockResolvedValue({ id: 'link-1' })

    await unlinkLocationFromCredential({
      credentialId: 'cred-1',
      locationId: 'loc-1',
      organizationId: 'org-1',
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(mocks.deleteFn).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        action: AUDIT_ACTIONS.NHI_LINK_DELETE,
        resourceType: RESOURCE_TYPES.NHI_LINK,
        resourceId: 'link-1',
        before: {
          credentialId: 'cred-1',
          locationId: 'loc-1',
        },
      }),
    )
  })
})

describe('createManualLocation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', identifier: 'test-key' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = { insert: mocks.insert }
      return fn(tx)
    })
    mocks.validateLocationServiceTypeBelongsToOrg.mockResolvedValue(undefined)
    mocks.usersBelongToOrg.mockResolvedValue(true)
  })

  it('integration_id なしで Location を作成し audit log を記録する', async () => {
    mocks.findFirstLocations.mockResolvedValue(undefined)

    const result = await createManualLocation({
      organizationId: 'org-1',
      identifier: 'test-key',
      serviceId: 'lsvc-1',
      typeId: 'ltype-1',
      note: 'テスト用',
      createdByUserId: 'user-1',
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(result).toEqual({ id: 'generated-id', identifier: 'test-key' })
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        integrationId: null,
        serviceId: 'lsvc-1',
        typeId: 'ltype-1',
      }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        action: AUDIT_ACTIONS.LOCATION_CREATE,
        resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
        after: {
          identifier: 'test-key',
          serviceId: 'lsvc-1',
          typeId: 'ltype-1',
          adminUserIds: ['user-1'],
        },
      }),
      expect.anything(),
    )
  })

  it('adminUserIds 未指定なら作成者を管理者に登録する', async () => {
    mocks.findFirstLocations.mockResolvedValue(undefined)

    await createManualLocation({
      organizationId: 'org-1',
      identifier: 'test-key',
      serviceId: 'lsvc-1',
      typeId: 'ltype-1',
      createdByUserId: 'user-1',
      actorType: 'user',
      actorId: 'user-1',
    })

    // Location 本体 + 管理者の 2 回 INSERT される
    expect(mocks.insert).toHaveBeenCalledTimes(2)
    expect(mocks.insertValues).toHaveBeenCalledWith([
      { id: 'generated-id', locationId: 'generated-id', userId: 'user-1' },
    ])
  })

  it('adminUserIds 指定時はそのユーザーを管理者に登録する', async () => {
    mocks.findFirstLocations.mockResolvedValue(undefined)

    await createManualLocation({
      organizationId: 'org-1',
      identifier: 'test-key',
      serviceId: 'lsvc-1',
      typeId: 'ltype-1',
      adminUserIds: ['user-2', 'user-3'],
      createdByUserId: 'user-1',
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(mocks.insertValues).toHaveBeenCalledWith([
      { id: 'generated-id', locationId: 'generated-id', userId: 'user-2' },
      { id: 'generated-id', locationId: 'generated-id', userId: 'user-3' },
    ])
  })

  it('他組織のユーザーを管理者に指定すると INVALID_ADMIN で拒否する', async () => {
    mocks.findFirstLocations.mockResolvedValue(undefined)
    mocks.usersBelongToOrg.mockResolvedValue(false)

    await expect(
      createManualLocation({
        organizationId: 'org-1',
        identifier: 'test-key',
        serviceId: 'lsvc-1',
        typeId: 'ltype-1',
        adminUserIds: ['user-from-other-org'],
        createdByUserId: 'user-1',
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toMatchObject({ code: 'INVALID_ADMIN' })

    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it('serviceId/typeId が組織に属さない場合エラーを投げる', async () => {
    mocks.validateLocationServiceTypeBelongsToOrg.mockRejectedValue(
      new ServiceConfigError('Service not found or does not belong to this organization', 'TENANT_MISMATCH'),
    )

    await expect(
      createManualLocation({
        organizationId: 'org-1',
        identifier: 'test-key',
        serviceId: 'lsvc-other-org',
        typeId: 'ltype-other-org',
        createdByUserId: 'user-1',
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toMatchObject({ code: 'TENANT_MISMATCH' })
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it('同じサービス・識別子の手動 Location が存在する場合 DUPLICATE エラーを投げる', async () => {
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-existing' })

    await expect(
      createManualLocation({
        organizationId: 'org-1',
        identifier: 'test-key',
        serviceId: 'lsvc-1',
        typeId: 'ltype-1',
        createdByUserId: 'user-1',
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toMatchObject({ code: 'DUPLICATE' })
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it('INSERT 時の unique 制約違反 (23505) を DUPLICATE エラーに変換する', async () => {
    mocks.findFirstLocations.mockResolvedValue(undefined)
    mocks.transaction.mockRejectedValue(Object.assign(new Error('duplicate key'), { code: '23505' }))

    await expect(
      createManualLocation({
        organizationId: 'org-1',
        identifier: 'test-key',
        serviceId: 'lsvc-1',
        typeId: 'ltype-1',
        createdByUserId: 'user-1',
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toMatchObject({ code: 'DUPLICATE' })
  })
})

describe('createManualLocationForCredential', () => {
  const params = {
    organizationId: 'org-1',
    credentialId: 'cred-1',
    identifier: 'test-key',
    serviceId: 'lsvc-1',
    typeId: 'ltype-1',
    createdByUserId: 'user-1',
    actorType: 'user' as const,
    actorId: 'user-1',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', identifier: 'test-key' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = { insert: mocks.insert }
      return fn(tx)
    })
    mocks.validateLocationServiceTypeBelongsToOrg.mockResolvedValue(undefined)
    mocks.usersBelongToOrg.mockResolvedValue(true)
  })

  it('Credential が見つからない場合、Location を作成せず NOT_FOUND を投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(createManualLocationForCredential(params))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(mocks.insert).not.toHaveBeenCalled()
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('Location 作成と紐付けを 1 トランザクションで実行し audit log を 2 件記録する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'cred-1', organizationId: 'org-1' })
    mocks.findFirstLocations.mockResolvedValue(undefined)

    const result = await createManualLocationForCredential(params)

    expect(result).toEqual({ id: 'generated-id', identifier: 'test-key' })
    expect(mocks.transaction).toHaveBeenCalledTimes(1)
    // insert: 1 (location) + 1 (location_admins) + 1 (nhi_link)
    expect(mocks.insert).toHaveBeenCalledTimes(3)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: AUDIT_ACTIONS.LOCATION_CREATE }),
      expect.anything(),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.NHI_LINK_CREATE,
        after: { credentialId: 'cred-1', locationId: 'generated-id' },
      }),
      expect.anything(),
    )
  })

  it('adminUserIds 未指定なら作成者を Location の管理者に登録する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'cred-1', organizationId: 'org-1' })
    mocks.findFirstLocations.mockResolvedValue(undefined)

    await createManualLocationForCredential(params)

    expect(mocks.insertValues).toHaveBeenCalledWith([
      { id: 'generated-id', locationId: 'generated-id', userId: 'user-1' },
    ])
  })

  it('重複識別子の場合 DUPLICATE を投げて何も作成しない', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'cred-1', organizationId: 'org-1' })
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-existing' })

    await expect(createManualLocationForCredential(params))
      .rejects.toMatchObject({ code: 'DUPLICATE' })
    expect(mocks.insert).not.toHaveBeenCalled()
  })
})

describe('テナント検証', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('createCredential: serviceId/keyTypeId が組織に属さない場合エラーを投げる', async () => {
    mocks.validateServiceKeyTypeBelongsToOrg.mockRejectedValue(
      new ServiceConfigError(
        'Service not found or does not belong to this organization',
        'TENANT_MISMATCH',
      ),
    )

    await expect(
      createCredential({
        organizationId: 'org-1',
        serviceId: 'svc-other-org',
        keyTypeId: 'kt-other-org',
        createdByUserId: 'user-1',
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toThrow(ServiceConfigError)

    expect(mocks.validateServiceKeyTypeBelongsToOrg).toHaveBeenCalledWith(
      'org-1',
      'svc-other-org',
      'kt-other-org',
    )
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it('updateCredential: serviceId 更新時にテナント検証が実行される', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
    })
    mocks.validateServiceKeyTypeBelongsToOrg.mockRejectedValue(
      new ServiceConfigError(
        'Service not found or does not belong to this organization',
        'TENANT_MISMATCH',
      ),
    )

    await expect(
      updateCredential({
        credentialId: 'cred-1',
        organizationId: 'org-1',
        updates: { serviceId: 'svc-other-org' },
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toThrow(ServiceConfigError)

    expect(mocks.validateServiceKeyTypeBelongsToOrg).toHaveBeenCalledWith(
      'org-1',
      'svc-other-org',
      'kt-1',
    )
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('updateCredential: serviceId/keyTypeId 以外の更新ではテナント検証をスキップする', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      purpose: 'old purpose',
    })
    const returningMock = vi.fn().mockResolvedValue([{ id: 'cred-1', serviceId: 'svc-1' }])
    const whereMock = vi.fn().mockReturnValue({ returning: returningMock })
    mocks.updateSet = vi.fn().mockReturnValue({ where: whereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })

    await updateCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      updates: { purpose: 'new purpose' },
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(mocks.validateServiceKeyTypeBelongsToOrg).not.toHaveBeenCalled()
  })
})

describe('ownerTeamId のテナント境界', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // 先行する describe が mockRejectedValue を残すため、既定の解決値を明示的に戻す
    mocks.validateServiceKeyTypeBelongsToOrg.mockResolvedValue(undefined)
    mocks.teamBelongsToOrg.mockResolvedValue(true)
    mocks.usersBelongToOrg.mockResolvedValue(true)
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', serviceId: 'svc-1' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = { insert: mocks.insert }
      return fn(tx)
    })
    mocks.updateSet.mockReturnValue({ where: vi.fn().mockReturnValue({ returning: returningMock }) })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  it('createCredential: 他組織の team を指定すると NOT_FOUND で拒否する', async () => {
    mocks.teamBelongsToOrg.mockResolvedValueOnce(false)

    await expect(createCredential({
      organizationId: 'org-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      ownerTeamId: 'team-from-other-org',
      createdByUserId: 'user-1',
      actorType: 'user',
      actorId: 'user-1',
    })).rejects.toBeInstanceOf(CredentialServiceError)

    expect(mocks.insert).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('createCredential: ownerTeamId 未指定なら検証は走らない', async () => {
    await createCredential({
      organizationId: 'org-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      createdByUserId: 'user-1',
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(mocks.teamBelongsToOrg).not.toHaveBeenCalled()
  })

  it('updateCredential: 他組織の team に付け替えようとすると NOT_FOUND で拒否する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      organizationId: 'org-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
    })
    mocks.teamBelongsToOrg.mockResolvedValueOnce(false)

    await expect(updateCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      updates: { ownerTeamId: 'team-from-other-org' },
      actorType: 'user',
      actorId: 'user-1',
    })).rejects.toBeInstanceOf(CredentialServiceError)

    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('updateCredential: ownerTeamId を null にクリアする場合は検証しない', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      organizationId: 'org-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      ownerTeamId: 'team-1',
    })

    await updateCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      updates: { ownerTeamId: null },
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(mocks.teamBelongsToOrg).not.toHaveBeenCalled()
  })
})
