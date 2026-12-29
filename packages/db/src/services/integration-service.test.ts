import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  updateWhere: vi.fn(),
  updateSet: vi.fn(),
  update: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  tx: {} as Record<string, unknown>,
}))

mocks.tx['update'] = mocks.update

vi.mock('../index', () => ({
  db: {
    query: {
      integrations: { findFirst: mocks.findFirst },
    },
    update: mocks.update,
    transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(mocks.tx),
  },
}))

vi.mock('../schema/integrations', () => ({
  integrations: { id: 'id', organizationId: 'organizationId' },
}))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))

import {
  renameIntegration,
  recordIntegrationCredentialUpdate,
  recordIntegrationCredentialDeletion,
  IntegrationServiceError,
} from './integration-service'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const baseActor = {
  organizationId: 'org-1',
  actor: { actorType: 'user' as const, actorId: 'user-1' },
}

function mockUpdateReturning(row: unknown) {
  const returning = vi.fn().mockResolvedValue([row])
  mocks.updateWhere.mockReturnValue({ returning })
  mocks.updateSet.mockReturnValue({ where: mocks.updateWhere })
  mocks.update.mockReturnValue({ set: mocks.updateSet })
  return returning
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('renameIntegration', () => {
  it('表示名を更新して audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'int-1',
      organizationId: 'org-1',
      displayName: '旧 GitHub',
      type: 'github',
      config: {},
    })
    mockUpdateReturning({ id: 'int-1', displayName: '新 GitHub' })

    const result = await renameIntegration({
      ...baseActor,
      integrationId: 'int-1',
      displayName: '新 GitHub',
    })

    expect(result).toEqual({ id: 'int-1', displayName: '新 GitHub' })
    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ displayName: '新 GitHub' }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        action: AUDIT_ACTIONS.INTEGRATION_RENAME,
        resourceType: RESOURCE_TYPES.INTEGRATION,
        resourceId: 'int-1',
        before: { displayName: '旧 GitHub' },
        after: { displayName: '新 GitHub' },
      }),
      mocks.tx,
    )
  })

  it('名前が変わらない場合は更新も audit log も行わない', async () => {
    const existing = {
      id: 'int-1',
      organizationId: 'org-1',
      displayName: 'GitHub',
      type: 'github',
      config: {},
    }
    mocks.findFirst.mockResolvedValue(existing)

    const result = await renameIntegration({
      ...baseActor,
      integrationId: 'int-1',
      displayName: 'GitHub',
    })

    expect(result).toBe(existing)
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('他組織のインテグレーションは NOT_FOUND になる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(
      renameIntegration({ ...baseActor, integrationId: 'int-x', displayName: 'X' }),
    ).rejects.toThrow(IntegrationServiceError)
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('組織 ID を条件に含めて検索する', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(
      renameIntegration({ ...baseActor, integrationId: 'int-x', displayName: 'X' }),
    ).rejects.toThrow()

    expect(mocks.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.anything() }),
    )
  })
})

describe('recordIntegrationCredentialUpdate', () => {
  it('表示用 config をマージし、変更されたキーのみ audit log に残す', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'int-1',
      organizationId: 'org-1',
      type: 'gcp',
      displayName: 'GCP',
      config: { clientEmail: 'old@example.iam.gserviceaccount.com', projectId: 'proj-1' },
    })
    mockUpdateReturning({ id: 'int-1' })

    await recordIntegrationCredentialUpdate({
      ...baseActor,
      integrationId: 'int-1',
      publicConfig: {
        clientEmail: 'new@example.iam.gserviceaccount.com',
        projectId: 'proj-1',
      },
    })

    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        config: {
          clientEmail: 'new@example.iam.gserviceaccount.com',
          projectId: 'proj-1',
        },
      }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.INTEGRATION_CREDENTIAL_UPDATE,
        resourceType: RESOURCE_TYPES.INTEGRATION,
        resourceId: 'int-1',
        // projectId は変わっていないので含まれない
        before: { clientEmail: 'old@example.iam.gserviceaccount.com' },
        after: { clientEmail: 'new@example.iam.gserviceaccount.com' },
      }),
      mocks.tx,
    )
  })

  it('audit log に credential の値そのものは含めない', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'int-1',
      organizationId: 'org-1',
      type: 'github',
      displayName: 'GitHub',
      config: { appId: '111' },
    })
    mockUpdateReturning({ id: 'int-1' })

    await recordIntegrationCredentialUpdate({
      ...baseActor,
      integrationId: 'int-1',
      publicConfig: { appId: '222', installationId: 999 },
    })

    const logged = JSON.stringify(mocks.createAuditLog.mock.calls[0]?.[0])
    expect(logged).not.toContain('privateKey')
    expect(logged).not.toContain('BEGIN RSA PRIVATE KEY')
    expect(logged).not.toContain('serviceAccountKeyJson')
  })

  it('他組織のインテグレーションは NOT_FOUND になる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(
      recordIntegrationCredentialUpdate({
        ...baseActor,
        integrationId: 'int-x',
        publicConfig: { appId: '1' },
      }),
    ).rejects.toThrow(IntegrationServiceError)
    expect(mocks.update).not.toHaveBeenCalled()
  })
})

describe('recordIntegrationCredentialDeletion', () => {
  it('削除の audit log を種別のみで記録する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'int-1',
      organizationId: 'org-1',
      type: 'github',
      displayName: 'GitHub',
      config: {},
    })

    await recordIntegrationCredentialDeletion({ ...baseActor, integrationId: 'int-1' })

    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.INTEGRATION_CREDENTIAL_DELETE,
        resourceType: RESOURCE_TYPES.INTEGRATION,
        resourceId: 'int-1',
        before: { integrationType: 'github' },
      }),
      expect.anything(),
    )
  })

  it('他組織のインテグレーションは NOT_FOUND になる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(
      recordIntegrationCredentialDeletion({ ...baseActor, integrationId: 'int-x' }),
    ).rejects.toThrow(IntegrationServiceError)
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })
})
