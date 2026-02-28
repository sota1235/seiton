import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  insertValues: vi.fn().mockResolvedValue(undefined),
  insert: vi.fn(),
  createId: vi.fn().mockReturnValue('generated-id'),
}))

mocks.insert.mockReturnValue({ values: mocks.insertValues })

vi.mock('./index', () => ({
  db: {
    insert: mocks.insert,
  },
}))

vi.mock('./schema/audit-logs', () => ({
  auditLogs: { __table: 'audit_logs' },
}))

vi.mock('@paralleldrive/cuid2', () => ({
  createId: mocks.createId,
}))

import { createAuditLog } from './audit-log-helper'

describe('createAuditLog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
  })

  it('正しいパラメータで db.insert を呼ぶ', async () => {
    await createAuditLog({
      organizationId: 'org-1',
      actorType: 'user',
      actorId: 'user-1',
      action: 'enrichment.create',
      resourceType: 'identity_substance',
      resourceId: 'sub-1',
      after: { serviceName: 'My Service' },
    })

    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.insertValues).toHaveBeenCalledWith({
      id: 'generated-id',
      organizationId: 'org-1',
      actorType: 'user',
      actorId: 'user-1',
      action: 'enrichment.create',
      resourceType: 'identity_substance',
      resourceId: 'sub-1',
      before: null,
      after: { serviceName: 'My Service' },
    })
  })

  it('before/after が省略された場合 null になる', async () => {
    await createAuditLog({
      organizationId: 'org-1',
      actorType: 'system',
      actorId: null,
      action: 'nhi_link.create',
      resourceType: 'nhi_link',
      resourceId: 'link-1',
    })

    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        before: null,
        after: null,
      }),
    )
  })

  it('before を指定した場合に正しく渡される', async () => {
    await createAuditLog({
      organizationId: 'org-1',
      actorType: 'user',
      actorId: 'user-1',
      action: 'substance.update',
      resourceType: 'identity_substance',
      resourceId: 'sub-1',
      before: { purpose: 'old purpose' },
      after: { purpose: 'new purpose' },
    })

    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        before: { purpose: 'old purpose' },
        after: { purpose: 'new purpose' },
      }),
    )
  })
})
