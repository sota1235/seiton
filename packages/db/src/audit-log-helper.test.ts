import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from './audit-log-constants'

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
import { InvalidActorError, type Actor } from './actor'

describe('createAuditLog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
  })

  it('正しいパラメータで db.insert を呼ぶ', async () => {
    await createAuditLog({
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
      action: AUDIT_ACTIONS.ENRICHMENT_CREATE,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: 'sub-1',
      after: { serviceName: 'My Service' },
    })

    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.insertValues).toHaveBeenCalledWith({
      id: 'generated-id',
      organizationId: 'org-1',
      actorType: 'user',
      actorId: 'user-1',
      apiTokenId: null,
      action: AUDIT_ACTIONS.ENRICHMENT_CREATE,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: 'sub-1',
      before: null,
      after: { serviceName: 'My Service' },
    })
  })

  it('before/after が省略された場合 null になる', async () => {
    await createAuditLog({
      organizationId: 'org-1',
      actor: { actorType: 'system', actorId: null },
      action: AUDIT_ACTIONS.NHI_LINK_CREATE,
      resourceType: RESOURCE_TYPES.NHI_LINK,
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
      actor: { actorType: 'user', actorId: 'user-1' },
      action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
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

  it('api_token の actor はユーザー ID と api_token_id の両方を書き込む', async () => {
    await createAuditLog({
      organizationId: 'org-1',
      actor: { actorType: 'api_token', actorId: 'user-1', apiTokenId: 'token-1' },
      action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: 'sub-1',
    })

    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        actorType: 'api_token',
        actorId: 'user-1',
        apiTokenId: 'token-1',
      }),
    )
  })

  it('api_token なのに apiTokenId が無ければ INSERT せずに InvalidActorError', async () => {
    const actor = { actorType: 'api_token', actorId: 'user-1' } as unknown as Actor
    await expect(
      createAuditLog({
        organizationId: 'org-1',
        actor,
        action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
        resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
        resourceId: 'sub-1',
      }),
    ).rejects.toThrow(InvalidActorError)
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it('tx が渡された場合はそちらの insert を使う', async () => {
    const txValues = vi.fn().mockResolvedValue(undefined)
    const tx = { insert: vi.fn().mockReturnValue({ values: txValues }) }
    await createAuditLog({
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
      action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
      resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
      resourceId: 'sub-1',
    }, tx as never)
    expect(tx.insert).toHaveBeenCalledTimes(1)
    expect(mocks.insert).not.toHaveBeenCalled()
  })
})
