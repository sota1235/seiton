import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  insertValues: vi.fn(),
  insert: vi.fn(),
  transaction: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  createId: vi.fn().mockReturnValue('generated-id'),
  validateServiceKeyTypeBelongsToOrg: vi.fn().mockResolvedValue(undefined),
  teamBelongsToOrg: vi.fn().mockResolvedValue(true),
  userBelongsToOrg: vi.fn().mockResolvedValue(true),
}))

vi.mock('../index', () => ({
  db: {
    query: {
      identityLocations: { findFirst: mocks.findFirst, findMany: mocks.findMany },
    },
    insert: mocks.insert,
    transaction: mocks.transaction,
  },
}))

vi.mock('./credential-config-service', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./credential-config-service')>()
  return {
    ...actual,
    validateServiceKeyTypeBelongsToOrg: mocks.validateServiceKeyTypeBelongsToOrg,
  }
})
vi.mock('../schema/identity-locations', () => ({ identityLocations: {} }))
vi.mock('../schema/identity-credentials', () => ({ identityCredentials: {} }))
vi.mock('../schema/nhi-links', () => ({ nhiLinks: {} }))
vi.mock('../schema/credential-admins', () => ({ credentialAdmins: {} }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))
vi.mock('./tenant-validation', () => ({
  teamBelongsToOrg: mocks.teamBelongsToOrg,
  userBelongsToOrg: mocks.userBelongsToOrg,
}))

import { performEnrichment, EnrichmentError } from './enrichment-service'
import { CredentialConfigError } from './credential-config-service'

const baseParams = {
  locationId: 'loc-1',
  organizationId: 'org-1',
  enrichment: {
    serviceId: 'svc-1',
    keyTypeId: 'kt-1',
  },
  enrichmentSource: 'web' as const,
  actorType: 'user' as const,
  actorId: 'user-1',
}

describe('performEnrichment', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', serviceId: 'svc-1' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })

    // トランザクションモック: コールバックに tx を渡して実行
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = {
        insert: mocks.insert,
      }
      return fn(tx)
    })
  })

  it('Location が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(performEnrichment(baseParams)).rejects.toThrow(EnrichmentError)
    await expect(performEnrichment(baseParams)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('既にリンク済みの Location でも新しい Credential を作成できる', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
    })
    mocks.findMany.mockResolvedValue([
      { id: 'loc-1', identifier: 'ghp_****abcd' },
    ])

    const result = await performEnrichment(baseParams)

    expect(result.credential.id).toBe('generated-id')
    expect(result.linkedLocationCount).toBe(1)
    // insert: 1 (credential) + 1 (nhiLink)
    expect(mocks.insert).toHaveBeenCalledTimes(2)
  })

  it('Credential を作成し、同一 identifier の Location をすべてリンクする', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
    })
    mocks.findMany.mockResolvedValue([
      { id: 'loc-1', identifier: 'ghp_****abcd' },
      { id: 'loc-2', identifier: 'ghp_****abcd' },
    ])

    const result = await performEnrichment(baseParams)

    expect(result.credential.id).toBe('generated-id')
    expect(result.credential.serviceId).toBe('svc-1')
    expect(result.linkedLocationCount).toBe(2)
    // insert: 1 (credential) + 2 (nhiLinks for loc-1 and loc-2)
    expect(mocks.insert).toHaveBeenCalledTimes(3)
  })

  it('トランザクション内で書き込み処理が実行される', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
    })
    mocks.findMany.mockResolvedValue([
      { id: 'loc-1', identifier: 'ghp_****abcd' },
    ])

    await performEnrichment(baseParams)

    expect(mocks.transaction).toHaveBeenCalledTimes(1)
  })

  it('adminUserIds が指定された場合、管理者も同一トランザクション内で追加する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
    })
    mocks.findMany.mockResolvedValue([
      { id: 'loc-1', identifier: 'ghp_****abcd' },
    ])

    await performEnrichment({
      ...baseParams,
      adminUserIds: ['admin-1', 'admin-2'],
    })

    // insert: 1 (credential) + 1 (nhiLink) + 2 (credentialAdmins)
    expect(mocks.insert).toHaveBeenCalledTimes(4)
    // 管理者追加の audit log も記録される
    expect(mocks.createAuditLog).toHaveBeenCalledTimes(3) // 1 (enrichment) + 2 (admin adds)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CREDENTIAL_ADMIN_ADD,
        after: { userId: 'admin-1' },
      }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CREDENTIAL_ADMIN_ADD,
        after: { userId: 'admin-2' },
      }),
    )
  })

  it('adminUserIds が空配列の場合、管理者は追加しない', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
    })
    mocks.findMany.mockResolvedValue([
      { id: 'loc-1', identifier: 'ghp_****abcd' },
    ])

    await performEnrichment({
      ...baseParams,
      adminUserIds: [],
    })

    // insert: 1 (credential) + 1 (nhiLink)
    expect(mocks.insert).toHaveBeenCalledTimes(2)
    // audit log: 1 (enrichment のみ)
    expect(mocks.createAuditLog).toHaveBeenCalledTimes(1)
  })

  it('audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
    })
    mocks.findMany.mockResolvedValue([
      { id: 'loc-1', identifier: 'ghp_****abcd' },
    ])

    await performEnrichment(baseParams)

    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        actorType: 'user',
        actorId: 'user-1',
        action: AUDIT_ACTIONS.ENRICHMENT_CREATE,
        resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
        resourceId: 'generated-id',
      }),
    )
  })

  it('enrichmentSource が slack の場合、actorType が slack_user になる', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
    })
    mocks.findMany.mockResolvedValue([
      { id: 'loc-1', identifier: 'ghp_****abcd' },
    ])

    await performEnrichment({
      ...baseParams,
      enrichmentSource: 'slack',
      actorType: 'slack_user',
      actorId: 'slack-user-1',
    })

    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        actorType: 'slack_user',
        actorId: 'slack-user-1',
      }),
    )
  })

  it('serviceId/keyTypeId が組織に属さない場合 TENANT_MISMATCH エラーを投げる', async () => {
    mocks.validateServiceKeyTypeBelongsToOrg.mockRejectedValue(
      new CredentialConfigError(
        'Service not found or does not belong to this organization',
        'TENANT_MISMATCH',
      ),
    )

    await expect(performEnrichment(baseParams)).rejects.toThrow(CredentialConfigError)

    expect(mocks.validateServiceKeyTypeBelongsToOrg).toHaveBeenCalledWith(
      'org-1',
      'svc-1',
      'kt-1',
    )
    expect(mocks.transaction).not.toHaveBeenCalled()
  })
})

describe('performEnrichment のテナント境界', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.validateServiceKeyTypeBelongsToOrg.mockResolvedValue(undefined)
    mocks.teamBelongsToOrg.mockResolvedValue(true)
    mocks.userBelongsToOrg.mockResolvedValue(true)
    mocks.findFirst.mockResolvedValue({ id: 'loc-1', organizationId: 'org-1', identifier: 'KEY' })
    mocks.findMany.mockResolvedValue([{ id: 'loc-1' }])
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', serviceId: 'svc-1' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
      fn({ insert: mocks.insert }),
    )
  })

  it('他組織の ownerTeamId は NOT_FOUND で拒否する', async () => {
    mocks.teamBelongsToOrg.mockResolvedValueOnce(false)

    await expect(performEnrichment({
      ...baseParams,
      enrichment: { ...baseParams.enrichment, ownerTeamId: 'team-from-other-org' },
    })).rejects.toBeInstanceOf(EnrichmentError)

    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('他組織の adminUserIds は NOT_FOUND で拒否する', async () => {
    mocks.userBelongsToOrg.mockResolvedValueOnce(false)

    await expect(performEnrichment({
      ...baseParams,
      adminUserIds: ['user-from-other-org'],
    })).rejects.toBeInstanceOf(EnrichmentError)

    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('検証は呼び出し元の organizationId で行われる', async () => {
    await performEnrichment({
      ...baseParams,
      enrichment: { ...baseParams.enrichment, ownerTeamId: 'team-1' },
      adminUserIds: ['user-2'],
    })

    expect(mocks.teamBelongsToOrg).toHaveBeenCalledWith('team-1', 'org-1')
    expect(mocks.userBelongsToOrg).toHaveBeenCalledWith('user-2', 'org-1')
  })
})
