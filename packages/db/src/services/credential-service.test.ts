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
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  createId: vi.fn().mockReturnValue('generated-id'),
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
  },
}))

vi.mock('../schema/identity-credentials', () => ({ identityCredentials: {} }))
vi.mock('../schema/identity-locations', () => ({ identityLocations: {} }))
vi.mock('../schema/integrations', () => ({ integrations: {} }))
vi.mock('../schema/nhi-links', () => ({ nhiLinks: {} }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))

import { createCredential, updateCredential, revokeCredential, linkLocationToCredential, unlinkLocationFromCredential, createManualLocation, CredentialServiceError } from './credential-service'

describe('createCredential', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', serviceName: 'My Service' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
  })

  it('Credential を作成して audit log を記録する', async () => {
    const result = await createCredential({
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
        action: AUDIT_ACTIONS.CREDENTIAL_CREATE,
        resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
        resourceId: 'generated-id',
      }),
    )
  })
})

describe('updateCredential', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'cred-1', serviceName: 'Updated' }])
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
        updates: { serviceName: 'New' },
        actorType: 'user',
        actorId: 'user-1',
      }),
    ).rejects.toThrow(CredentialServiceError)
  })

  it('Credential を更新して audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      serviceName: 'Old',
      keyType: 'pat',
    })

    const result = await updateCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      updates: { serviceName: 'Updated' },
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(result).toEqual({ id: 'cred-1', serviceName: 'Updated' })
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
        before: { serviceName: 'Old' },
        after: { serviceName: 'Updated' },
      }),
    )
  })

  it('lastRotatedAt を更新して audit log を記録する', async () => {
    const oldDate = new Date('2024-01-01T00:00:00Z')
    const newDate = new Date('2025-06-15T00:00:00Z')
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      serviceName: 'My Service',
      lastRotatedAt: oldDate,
    })

    const result = await updateCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      updates: { lastRotatedAt: newDate },
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(result).toEqual({ id: 'cred-1', serviceName: 'Updated' })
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
      serviceName: 'My Service',
      lastRotatedAt: oldDate,
    })

    const result = await updateCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      updates: { lastRotatedAt: null },
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(result).toEqual({ id: 'cred-1', serviceName: 'Updated' })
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
  })

  it('manual インテグレーションが存在しない場合、作成してから Location を作成する', async () => {
    mocks.findFirstIntegrations.mockResolvedValue(undefined)

    const result = await createManualLocation({
      organizationId: 'org-1',
      identifier: 'test-key',
      integrationType: 'github',
      note: 'テスト用',
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(result).toEqual({ id: 'generated-id', identifier: 'test-key' })
    // insert: 1 (integration) + 1 (location)
    expect(mocks.insert).toHaveBeenCalledTimes(2)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        action: AUDIT_ACTIONS.LOCATION_CREATE,
        resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
        after: {
          identifier: 'test-key',
          integrationType: 'github',
        },
      }),
    )
  })

  it('manual インテグレーションが存在する場合、既存を使って Location を作成する', async () => {
    mocks.findFirstIntegrations.mockResolvedValue({ id: 'int-1', type: 'manual' })

    const result = await createManualLocation({
      organizationId: 'org-1',
      identifier: 'aws-key',
      integrationType: 'aws',
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(result).toEqual({ id: 'generated-id', identifier: 'test-key' })
    // insert: 1 (location only, no integration creation)
    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.LOCATION_CREATE,
      }),
    )
  })
})
