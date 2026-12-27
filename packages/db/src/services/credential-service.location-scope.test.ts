import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * 手動 Location の UPDATE / soft-delete が organization_id でスコープされて
 * いることを検証する。drizzle の演算子をモックして where 句の中身を覗く
 * （通常のテストでは SQL オブジェクトになり条件を読めないため）。
 */
const mocks = vi.hoisted(() => ({
  findFirstLocations: vi.fn(),
  findManyNhiLinks: vi.fn(),
  updateSet: vi.fn(),
  updateWhere: vi.fn(),
  update: vi.fn(),
  deleteWhere: vi.fn(),
  deleteFn: vi.fn(),
  transaction: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('drizzle-orm', () => ({
  and: (...conditions: unknown[]) => ({ op: 'and', conditions }),
  eq: (column: unknown, value: unknown) => ({ op: 'eq', column, value }),
  ne: (column: unknown, value: unknown) => ({ op: 'ne', column, value }),
  isNull: (column: unknown) => ({ op: 'isNull', column }),
}))
vi.mock('../index', () => ({
  db: {
    query: {
      identityCredentials: { findFirst: vi.fn() },
      identityLocations: { findFirst: mocks.findFirstLocations },
      integrations: { findFirst: vi.fn() },
      nhiLinks: { findFirst: vi.fn(), findMany: mocks.findManyNhiLinks },
    },
    insert: vi.fn(),
    update: mocks.update,
    delete: mocks.deleteFn,
    transaction: mocks.transaction,
  },
}))
vi.mock('../schema/identity-credentials', () => ({ identityCredentials: {} }))
vi.mock('../schema/identity-locations', () => ({
  identityLocations: {
    id: 'identity_locations.id',
    organizationId: 'identity_locations.organization_id',
    serviceId: 'identity_locations.service_id',
    identifier: 'identity_locations.identifier',
    integrationId: 'identity_locations.integration_id',
    archivedAt: 'identity_locations.archived_at',
  },
}))
vi.mock('../schema/integrations', () => ({ integrations: {} }))
vi.mock('../schema/nhi-links', () => ({ nhiLinks: { locationId: 'nhi_links.location_id' } }))
vi.mock('./service-config-service', () => ({
  validateServiceKeyTypeBelongsToOrg: vi.fn(),
  validateLocationServiceTypeBelongsToOrg: vi.fn().mockResolvedValue(undefined),
  ServiceConfigError: class ServiceConfigError extends Error {},
}))
vi.mock('./tenant-validation', () => ({ teamBelongsToOrg: vi.fn().mockResolvedValue(true) }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: vi.fn().mockReturnValue('generated-id') }))

import { updateManualLocation, deleteManualLocation } from './credential-service'

const MANUAL_LOCATION = {
  id: 'loc-1',
  organizationId: 'org-1',
  integrationId: null,
  serviceId: 'lsvc-1',
  typeId: 'ltype-1',
  identifier: 'old-key',
  note: null,
}

type Condition = { op: string; column?: unknown; value?: unknown; conditions?: Condition[] }

function flatten(condition: Condition): Condition[] {
  return condition.op === 'and' ? (condition.conditions ?? []).flatMap(flatten) : [condition]
}

function hasOrganizationScope(where: Condition): boolean {
  return flatten(where).some(
    (c) => c.op === 'eq' && c.column === 'identity_locations.organization_id' && c.value === 'org-1',
  )
}

describe('手動 Location の書き込みは organization_id でスコープする', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.updateWhere.mockReturnValue({ returning: vi.fn().mockResolvedValue([MANUAL_LOCATION]) })
    mocks.updateSet.mockReturnValue({ where: mocks.updateWhere })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
    mocks.deleteWhere.mockResolvedValue(undefined)
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
    mocks.findManyNhiLinks.mockResolvedValue([])
    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => unknown) =>
      fn({
        update: mocks.update,
        delete: mocks.deleteFn,
        query: { nhiLinks: { findMany: mocks.findManyNhiLinks } },
      }),
    )
  })

  it('updateManualLocation の UPDATE が organization_id を含む', async () => {
    mocks.findFirstLocations.mockResolvedValueOnce(MANUAL_LOCATION).mockResolvedValueOnce(undefined)

    await updateManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      updates: { identifier: 'new-key' },
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.updateWhere).toHaveBeenCalledTimes(1)
    expect(hasOrganizationScope(mocks.updateWhere.mock.calls[0]![0] as Condition)).toBe(true)
  })

  it('deleteManualLocation の soft-delete が organization_id を含む', async () => {
    mocks.findFirstLocations.mockResolvedValueOnce(MANUAL_LOCATION)

    await deleteManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.updateWhere).toHaveBeenCalledTimes(1)
    expect(hasOrganizationScope(mocks.updateWhere.mock.calls[0]![0] as Condition)).toBe(true)
  })
})
