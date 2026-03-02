import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  insertValues: vi.fn(),
  insert: vi.fn(),
  updateSet: vi.fn(),
  update: vi.fn(),
  transaction: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  createId: vi.fn().mockReturnValue('generated-id'),
}))

vi.mock('../index', () => ({
  db: {
    query: {
      identityLocations: { findFirst: mocks.findFirst, findMany: mocks.findMany },
    },
    insert: mocks.insert,
    update: mocks.update,
    transaction: mocks.transaction,
  },
}))

vi.mock('../schema/identity-locations', () => ({ identityLocations: {} }))
vi.mock('../schema/identity-substances', () => ({ identitySubstances: {} }))
vi.mock('../schema/nhi-links', () => ({ nhiLinks: {} }))
vi.mock('../schema/inbox-items', () => ({ inboxItems: {} }))
vi.mock('../schema/substance-admins', () => ({ substanceAdmins: {} }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))

import { performEnrichment, EnrichmentError } from './enrichment-service'

const baseParams = {
  locationId: 'loc-1',
  organizationId: 'org-1',
  enrichment: {
    serviceName: 'My Service',
    keyType: 'pat',
  },
  enrichmentSource: 'web' as const,
  actorType: 'user' as const,
  actorId: 'user-1',
}

describe('performEnrichment', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const returningMock = vi.fn().mockResolvedValue([{ id: 'generated-id', serviceName: 'My Service' }])
    mocks.insertValues.mockReturnValue({ returning: returningMock })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
    const updateReturningMock = vi.fn().mockResolvedValue([])
    const updateWhereMock = vi.fn().mockReturnValue({ returning: updateReturningMock })
    mocks.updateSet.mockReturnValue({ where: updateWhereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })

    // トランザクションモック: コールバックに tx を渡して実行
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = {
        insert: mocks.insert,
        update: mocks.update,
      }
      return fn(tx)
    })
  })

  it('Location が見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(performEnrichment(baseParams)).rejects.toThrow(EnrichmentError)
    await expect(performEnrichment(baseParams)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('既にリンク済みの場合 ALREADY_LINKED エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      nhiLinks: [{ substanceId: 'sub-1' }],
    })

    await expect(performEnrichment(baseParams)).rejects.toThrow(EnrichmentError)
    await expect(performEnrichment(baseParams)).rejects.toMatchObject({ code: 'ALREADY_LINKED' })
  })

  it('Substance を作成し、同一 identifier の未リンク Location をリンクする', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
      nhiLinks: [],
    })
    mocks.findMany.mockResolvedValue([
      { id: 'loc-1', identifier: 'ghp_****abcd', nhiLinks: [] },
      { id: 'loc-2', identifier: 'ghp_****abcd', nhiLinks: [] },
    ])

    const result = await performEnrichment(baseParams)

    expect(result.substance.id).toBe('generated-id')
    expect(result.substance.serviceName).toBe('My Service')
    expect(result.linkedLocationCount).toBe(2)
    // insert: 1 (substance) + 2 (nhiLinks for loc-1 and loc-2)
    expect(mocks.insert).toHaveBeenCalledTimes(3)
    // update: 2 (inbox_items for loc-1 and loc-2)
    expect(mocks.update).toHaveBeenCalledTimes(2)
  })

  it('トランザクション内で書き込み処理が実行される', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
      nhiLinks: [],
    })
    mocks.findMany.mockResolvedValue([
      { id: 'loc-1', identifier: 'ghp_****abcd', nhiLinks: [] },
    ])

    await performEnrichment(baseParams)

    expect(mocks.transaction).toHaveBeenCalledTimes(1)
  })

  it('adminUserIds が指定された場合、管理者も同一トランザクション内で追加する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
      nhiLinks: [],
    })
    mocks.findMany.mockResolvedValue([
      { id: 'loc-1', identifier: 'ghp_****abcd', nhiLinks: [] },
    ])

    await performEnrichment({
      ...baseParams,
      adminUserIds: ['admin-1', 'admin-2'],
    })

    // insert: 1 (substance) + 1 (nhiLink) + 2 (substanceAdmins)
    expect(mocks.insert).toHaveBeenCalledTimes(4)
    // 管理者追加の audit log も記録される
    expect(mocks.createAuditLog).toHaveBeenCalledTimes(3) // 1 (enrichment) + 2 (admin adds)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.SUBSTANCE_ADMIN_ADD,
        after: { userId: 'admin-1' },
      }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.SUBSTANCE_ADMIN_ADD,
        after: { userId: 'admin-2' },
      }),
    )
  })

  it('adminUserIds が空配列の場合、管理者は追加しない', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
      nhiLinks: [],
    })
    mocks.findMany.mockResolvedValue([
      { id: 'loc-1', identifier: 'ghp_****abcd', nhiLinks: [] },
    ])

    await performEnrichment({
      ...baseParams,
      adminUserIds: [],
    })

    // insert: 1 (substance) + 1 (nhiLink)
    expect(mocks.insert).toHaveBeenCalledTimes(2)
    // audit log: 1 (enrichment のみ)
    expect(mocks.createAuditLog).toHaveBeenCalledTimes(1)
  })

  it('audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
      nhiLinks: [],
    })
    mocks.findMany.mockResolvedValue([
      { id: 'loc-1', identifier: 'ghp_****abcd', nhiLinks: [] },
    ])

    await performEnrichment(baseParams)

    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        actorType: 'user',
        actorId: 'user-1',
        action: AUDIT_ACTIONS.ENRICHMENT_CREATE,
        resourceType: RESOURCE_TYPES.IDENTITY_SUBSTANCE,
        resourceId: 'generated-id',
      }),
    )
  })

  it('enrichmentSource が slack の場合、actorType が slack_user になる', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
      nhiLinks: [],
    })
    mocks.findMany.mockResolvedValue([
      { id: 'loc-1', identifier: 'ghp_****abcd', nhiLinks: [] },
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

  it('resolvedInboxCount が正しく返される', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'loc-1',
      identifier: 'ghp_****abcd',
      organizationId: 'org-1',
      nhiLinks: [],
    })
    mocks.findMany.mockResolvedValue([
      { id: 'loc-1', identifier: 'ghp_****abcd', nhiLinks: [] },
    ])
    // inbox_items の update が1件返すようにする
    const updateReturningMock = vi.fn().mockResolvedValue([{ id: 'inbox-1' }])
    const updateWhereMock = vi.fn().mockReturnValue({ returning: updateReturningMock })
    mocks.updateSet.mockReturnValue({ where: updateWhereMock })

    const result = await performEnrichment(baseParams)

    expect(result.resolvedInboxCount).toBe(1)
  })
})
