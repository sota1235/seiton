import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findFirstLocations: vi.fn(),
  findFirstIntegrations: vi.fn(),
  findFirstNhiLinks: vi.fn(),
  findManyNhiLinks: vi.fn(),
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
      nhiLinks: { findFirst: mocks.findFirstNhiLinks, findMany: mocks.findManyNhiLinks },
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

import { createCredential, updateCredential, archiveCredential, restoreCredential, setCredentialPlannedAction, restoreManualLocation, linkLocationToCredential, unlinkLocationFromCredential, createManualLocation, createManualLocationForCredential, updateManualLocation, deleteManualLocation, CredentialServiceError } from './credential-service'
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
      actor: { actorType: 'user', actorId: 'user-1' },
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

  it('名前は前後の空白を除いて保存し、空なら null（名前なし）にする', async () => {
    await createCredential({
      organizationId: 'org-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      name: '  本番デプロイ用  ',
      createdByUserId: 'user-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })
    expect(mocks.insertValues).toHaveBeenNthCalledWith(1, expect.objectContaining({ name: '本番デプロイ用' }))

    mocks.insertValues.mockClear()
    await createCredential({
      organizationId: 'org-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      name: '   ',
      createdByUserId: 'user-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })
    expect(mocks.insertValues).toHaveBeenNthCalledWith(1, expect.objectContaining({ name: null }))
  })

  it('adminUserIds 未指定なら作成者を管理者に登録する', async () => {
    await createCredential({
      organizationId: 'org-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      createdByUserId: 'user-1',
      actor: { actorType: 'user', actorId: 'user-1' },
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
    // Enrichment 経由の作成と同じく、管理者ごとの監査ログも残す
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CREDENTIAL_ADMIN_ADD,
        after: { userId: 'user-1' },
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
      actor: { actorType: 'user', actorId: 'user-1' },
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
      actor: { actorType: 'user', actorId: 'user-1' },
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
        actor: { actorType: 'user', actorId: 'user-1' },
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
        actor: { actorType: 'user', actorId: 'user-1' },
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
      actor: { actorType: 'user', actorId: 'user-1' },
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

  it('名前の変更・削除を audit log に変更前後の値つきで記録する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'cred-1', serviceId: 'svc-1', keyTypeId: 'kt-1', name: '旧名' })

    await updateCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      updates: { name: '新しい名前' },
      actor: { actorType: 'user', actorId: 'user-1' },
    })
    expect(mocks.updateSet).toHaveBeenCalledWith(expect.objectContaining({ name: '新しい名前' }))
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CREDENTIAL_UPDATE,
        actor: { actorType: 'user', actorId: 'user-1' },
        before: { name: '旧名' },
        after: { name: '新しい名前' },
      }),
    )

    // null は「名前を消す」指定として保存・記録する（undefined のように無視しない）
    await updateCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      updates: { name: null },
      actor: { actorType: 'user', actorId: 'user-1' },
    })
    expect(mocks.updateSet).toHaveBeenLastCalledWith(expect.objectContaining({ name: null }))
    expect(mocks.createAuditLog).toHaveBeenLastCalledWith(
      expect.objectContaining({ before: { name: '旧名' }, after: { name: null } }),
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
      actor: { actorType: 'user', actorId: 'user-1' },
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
      actor: { actorType: 'user', actorId: 'user-1' },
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

describe('archiveCredential', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.transaction.mockImplementation(async (fn: Function) => fn({ update: mocks.update }))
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
      archiveCredential({
        credentialId: 'cred-1',
        organizationId: 'org-1',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    ).rejects.toThrow(CredentialServiceError)
  })

  it('Credential を archived にし、nhiLinks は削除せず、audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      status: 'active',
      sourceIntegrationId: null,
      issuerStatus: null,
    })

    await archiveCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    // update: 1 (credential status)
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'archived' }),
    )
    // nhiLinks は削除しない（「失効した鍵がどこに残っているか」の導出に必要）
    expect(mocks.deleteFn).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CREDENTIAL_ARCHIVE,
        before: { status: 'active' },
        after: { status: 'archived' },
      }),
      expect.anything(),
    )
  })

  it('発行元同期対象は発行元で有効なうちはアーカイブできない（ISSUER_STILL_ACTIVE）', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      status: 'active',
      sourceIntegrationId: 'int-1',
      issuerStatus: 'active',
    })

    await expect(
      archiveCredential({
        credentialId: 'cred-1',
        organizationId: 'org-1',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    ).rejects.toMatchObject({ name: 'CredentialServiceError', code: 'ISSUER_STILL_ACTIVE' })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('発行元の一覧から消えたことが確認できていればアーカイブできる（状態が取れないクラス）', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      status: 'active',
      sourceIntegrationId: 'int-1',
      issuerStatus: null,
      issuerMissingSince: new Date('2026-09-01T00:00:00Z'),
    })
    mocks.findFirstIntegrations.mockResolvedValueOnce({ status: 'active' })

    await archiveCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.updateSet).toHaveBeenCalledWith(expect.objectContaining({ status: 'archived' }))
  })

  it('由来のインテグレーションが切断済みなら、発行元に存在していてもアーカイブできる', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      status: 'active',
      sourceIntegrationId: 'int-1',
      issuerStatus: null,
      issuerMissingSince: null,
    })
    mocks.findFirstIntegrations.mockResolvedValueOnce({ status: 'disconnected' })

    await archiveCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.updateSet).toHaveBeenCalledWith(expect.objectContaining({ status: 'archived' }))
  })

  it('発行元同期対象でも issuer_status が未取得（null）のうちはアーカイブできない', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      status: 'active',
      sourceIntegrationId: 'int-1',
      issuerStatus: null,
    })

    await expect(
      archiveCredential({
        credentialId: 'cred-1',
        organizationId: 'org-1',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    ).rejects.toMatchObject({ code: 'ISSUER_STILL_ACTIVE' })
  })

  it('発行元で失効が確認できていればアーカイブできる', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      status: 'active',
      sourceIntegrationId: 'int-1',
      issuerStatus: 'expired',
    })

    await archiveCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'archived' }),
    )
  })
})

describe('restoreCredential', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.transaction.mockImplementation(async (fn: Function) => fn({ update: mocks.update }))
    const updateReturningMock = vi.fn().mockResolvedValue([])
    const updateWhereMock = vi.fn().mockReturnValue({ returning: updateReturningMock })
    mocks.updateSet.mockReturnValue({ where: updateWhereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  it('archived でない Credential は復元できない（NOT_ARCHIVED）', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'cred-1', status: 'active' })

    await expect(
      restoreCredential({
        credentialId: 'cred-1',
        organizationId: 'org-1',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    ).rejects.toMatchObject({ code: 'NOT_ARCHIVED' })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('archived の Credential を active に戻し、audit log を記録する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'cred-1', status: 'archived' })

    await restoreCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'active' }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CREDENTIAL_RESTORE,
        before: { status: 'archived' },
        after: { status: 'active' },
      }),
      expect.anything(),
    )
  })
})

describe('setCredentialPlannedAction', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.transaction.mockImplementation(async (fn: Function) => fn({ update: mocks.update }))
    const updateWhereMock = vi.fn().mockResolvedValue(undefined)
    mocks.updateSet.mockReturnValue({ where: updateWhereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  it('廃止予定を設定し、監査ログを記録する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'cred-1', status: 'active', plannedAction: null, plannedActionNote: null })

    await setCredentialPlannedAction({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      plannedAction: 'revoke',
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ plannedAction: 'revoke' }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CREDENTIAL_PLANNED_ACTION_UPDATE,
        before: { plannedAction: null, plannedActionNote: null },
        after: { plannedAction: 'revoke', plannedActionNote: null },
      }),
      expect.anything(),
    )
  })

  it('メモ付きで設定でき、監査ログにメモが残る', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1', status: 'active', plannedAction: null, plannedActionNote: null,
    })

    await setCredentialPlannedAction({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      plannedAction: 'revoke',
      note: '移行完了後に失効させる',
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ plannedAction: 'revoke', plannedActionNote: '移行完了後に失効させる' }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        after: { plannedAction: 'revoke', plannedActionNote: '移行完了後に失効させる' },
      }),
      expect.anything(),
    )
  })

  it('note 未指定の再設定では既存メモを維持する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1', status: 'active', plannedAction: 'revoke', plannedActionNote: '既存メモ',
    })

    await setCredentialPlannedAction({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      plannedAction: 'revoke',
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ plannedActionNote: '既存メモ' }),
    )
  })

  it('null 渡しで宣言を取り消すとメモも削除され、監査ログには残る', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1', status: 'active', plannedAction: 'revoke', plannedActionNote: '移行完了後に失効させる',
    })

    await setCredentialPlannedAction({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      plannedAction: null,
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ plannedAction: null, plannedActionNote: null }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        before: { plannedAction: 'revoke', plannedActionNote: '移行完了後に失効させる' },
        after: { plannedAction: null, plannedActionNote: null },
      }),
      expect.anything(),
    )
  })

  it('アーカイブ済みの Credential には宣言できない（ARCHIVED）', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'cred-1', status: 'archived', plannedAction: null, plannedActionNote: null })

    await expect(
      setCredentialPlannedAction({
        credentialId: 'cred-1',
        organizationId: 'org-1',
        plannedAction: 'revoke',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    ).rejects.toMatchObject({ code: 'ARCHIVED' })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('アーカイブ済みでも宣言の取り消し（null）は受け付ける', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'cred-1', status: 'archived', plannedAction: 'revoke', plannedActionNote: 'memo' })

    await setCredentialPlannedAction({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      plannedAction: null,
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.updateSet).toHaveBeenCalledWith(expect.objectContaining({ plannedAction: null }))
  })

  it('Credential が見つからない場合 NOT_FOUND を投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(
      setCredentialPlannedAction({
        credentialId: 'cred-x',
        organizationId: 'org-1',
        plannedAction: 'revoke',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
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
        actor: { actorType: 'user', actorId: 'user-1' },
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
        actor: { actorType: 'user', actorId: 'user-1' },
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
        actor: { actorType: 'user', actorId: 'user-1' },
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
      actor: { actorType: 'user', actorId: 'user-1' },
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
        actor: { actorType: 'user', actorId: 'user-1' },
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
        actor: { actorType: 'user', actorId: 'user-1' },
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
      actor: { actorType: 'user', actorId: 'user-1' },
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
      actor: { actorType: 'user', actorId: 'user-1' },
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
      actor: { actorType: 'user', actorId: 'user-1' },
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
      actor: { actorType: 'user', actorId: 'user-1' },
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
        actor: { actorType: 'user', actorId: 'user-1' },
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
        actor: { actorType: 'user', actorId: 'user-1' },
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
        actor: { actorType: 'user', actorId: 'user-1' },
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
        actor: { actorType: 'user', actorId: 'user-1' },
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
    actor: { actorType: 'user' as const, actorId: 'user-1' },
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
        actor: { actorType: 'user', actorId: 'user-1' },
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
        actor: { actorType: 'user', actorId: 'user-1' },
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
      actor: { actorType: 'user', actorId: 'user-1' },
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
      actor: { actorType: 'user', actorId: 'user-1' },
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
      actor: { actorType: 'user', actorId: 'user-1' },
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
      actor: { actorType: 'user', actorId: 'user-1' },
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
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.teamBelongsToOrg).not.toHaveBeenCalled()
  })
})

describe('updateManualLocation', () => {
  const MANUAL_LOCATION = {
    id: 'loc-1',
    organizationId: 'org-1',
    integrationId: null,
    serviceId: 'lsvc-1',
    typeId: 'ltype-1',
    identifier: 'old-key',
    note: null,
  }

  function mockUpdateReturning(row: Record<string, unknown>) {
    const returningMock = vi.fn().mockResolvedValue([row])
    mocks.updateSet.mockReturnValue({ where: vi.fn().mockReturnValue({ returning: returningMock }) })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.validateLocationServiceTypeBelongsToOrg.mockResolvedValue(undefined)
    mockUpdateReturning({ ...MANUAL_LOCATION, identifier: 'new-key' })
  })

  it('識別子・タイプ・Note を更新し audit log を記録する', async () => {
    // 1 回目: 対象 Location の取得、2 回目: 重複チェック
    mocks.findFirstLocations
      .mockResolvedValueOnce(MANUAL_LOCATION)
      .mockResolvedValueOnce(undefined)

    const result = await updateManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      updates: { identifier: 'new-key', typeId: 'ltype-2', note: 'メモ' },
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(result).toEqual({ ...MANUAL_LOCATION, identifier: 'new-key' })
    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ identifier: 'new-key', typeId: 'ltype-2', note: 'メモ' }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        action: AUDIT_ACTIONS.LOCATION_UPDATE,
        resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
        resourceId: 'loc-1',
        before: { identifier: 'old-key', typeId: 'ltype-1', note: null },
        after: { identifier: 'new-key', typeId: 'ltype-2', note: 'メモ' },
      }),
    )
  })

  it('変更が無い場合は UPDATE も監査ログも行わない', async () => {
    mocks.findFirstLocations.mockResolvedValueOnce(MANUAL_LOCATION)

    const result = await updateManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      updates: { identifier: 'old-key', serviceId: 'lsvc-1', typeId: 'ltype-1', note: null },
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    // updatedAt だけ進み、before/after が空の location.update 行が
    // 履歴に積まれるのを防ぐ
    expect(result).toEqual(MANUAL_LOCATION)
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('Location が存在しない場合 NOT_FOUND を投げる', async () => {
    mocks.findFirstLocations.mockResolvedValueOnce(undefined)

    await expect(updateManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      updates: { identifier: 'new-key' },
      actor: { actorType: 'user', actorId: 'user-1' },
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })

    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('スキャナ由来の Location は SCANNER_MANAGED を投げる', async () => {
    mocks.findFirstLocations.mockResolvedValueOnce({ ...MANUAL_LOCATION, integrationId: 'int-1' })

    await expect(updateManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      updates: { identifier: 'new-key' },
      actor: { actorType: 'user', actorId: 'user-1' },
    })).rejects.toMatchObject({ code: 'SCANNER_MANAGED' })

    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('同じサービスに同一識別子が存在する場合 DUPLICATE を投げる', async () => {
    mocks.findFirstLocations
      .mockResolvedValueOnce(MANUAL_LOCATION)
      .mockResolvedValueOnce({ id: 'loc-2' })

    await expect(updateManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      updates: { identifier: 'new-key' },
      actor: { actorType: 'user', actorId: 'user-1' },
    })).rejects.toMatchObject({ code: 'DUPLICATE' })

    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('識別子・サービスが変わらない場合は重複チェックを行わない', async () => {
    mocks.findFirstLocations.mockResolvedValueOnce(MANUAL_LOCATION)

    await updateManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      updates: { note: 'メモだけ更新' },
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.findFirstLocations).toHaveBeenCalledTimes(1)
  })

  it('serviceId/typeId が組織に属さない場合エラーを投げる', async () => {
    mocks.findFirstLocations.mockResolvedValueOnce(MANUAL_LOCATION)
    mocks.validateLocationServiceTypeBelongsToOrg.mockRejectedValue(
      new ServiceConfigError('Service not found or does not belong to this organization', 'TENANT_MISMATCH'),
    )

    await expect(updateManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      updates: { serviceId: 'lsvc-other-org', typeId: 'ltype-other-org' },
      actor: { actorType: 'user', actorId: 'user-1' },
    })).rejects.toBeInstanceOf(ServiceConfigError)

    expect(mocks.update).not.toHaveBeenCalled()
  })
})

describe('deleteManualLocation', () => {
  const MANUAL_LOCATION = {
    id: 'loc-1',
    organizationId: 'org-1',
    integrationId: null,
    serviceId: 'lsvc-1',
    typeId: 'ltype-1',
    identifier: 'test-key',
  }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.updateSet.mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
    mocks.deleteWhere.mockResolvedValue(undefined)
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
    mocks.findManyNhiLinks.mockResolvedValue([])
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = { update: mocks.update, delete: mocks.deleteFn, query: { nhiLinks: { findMany: mocks.findManyNhiLinks } } }
      return fn(tx)
    })
  })

  it('アーカイブ（soft delete）し、nhi_links は削除せず audit log を記録する', async () => {
    mocks.findFirstLocations.mockResolvedValueOnce(MANUAL_LOCATION)

    await deleteManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ archivedAt: expect.any(Date) }),
    )
    // nhi_links は削除しない（「失効した鍵がどこに残っているか」の導出と復元に必要）
    expect(mocks.deleteFn).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        action: AUDIT_ACTIONS.LOCATION_DELETE,
        resourceType: RESOURCE_TYPES.IDENTITY_LOCATION,
        resourceId: 'loc-1',
        before: { identifier: 'test-key', serviceId: 'lsvc-1', typeId: 'ltype-1' },
      }),
      expect.anything(),
    )
  })

  it('Location が存在しない場合 NOT_FOUND を投げる', async () => {
    mocks.findFirstLocations.mockResolvedValueOnce(undefined)

    await expect(deleteManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })

    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('スキャナ由来の Location は SCANNER_MANAGED を投げる', async () => {
    mocks.findFirstLocations.mockResolvedValueOnce({ ...MANUAL_LOCATION, integrationId: 'int-1' })

    await expect(deleteManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })).rejects.toMatchObject({ code: 'SCANNER_MANAGED' })

    expect(mocks.transaction).not.toHaveBeenCalled()
  })
})

// ---------------------------------------------------------------------------
// システム管理レコードのロック（spec-integration-credential-self-management.md §5.3）
// ---------------------------------------------------------------------------
describe('managed credential のロック', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.findFirstIntegrations.mockResolvedValue({
      id: 'int-1',
      displayName: 'Google Cloud (production)',
    })
    const returningMock = vi.fn().mockResolvedValue([{ id: 'cred-1' }])
    const whereMock = vi.fn().mockReturnValue({ returning: returningMock })
    mocks.updateSet.mockReturnValue({ where: whereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  it('接続中の管理 Credential はアーカイブできない（MANAGED_BY_INTEGRATION）', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      status: 'active',
      managedIntegrationId: 'int-1',
    })

    await expect(
      archiveCredential({
        credentialId: 'cred-1',
        organizationId: 'org-1',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    ).rejects.toMatchObject({
      name: 'ManagedInventoryError',
      code: 'MANAGED_BY_INTEGRATION',
      integrationId: 'int-1',
    })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('管理 Credential の serviceId / keyTypeId は変更できない（重複排除の同一性キーのため）', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      managedIntegrationId: 'int-1',
    })

    await expect(
      updateCredential({
        credentialId: 'cred-1',
        organizationId: 'org-1',
        updates: { keyTypeId: 'kt-2' },
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    ).rejects.toMatchObject({ code: 'MANAGED_BY_INTEGRATION' })
  })

  it('管理 Credential でもメタデータ（purpose 等）の編集は許可される', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'cred-1',
      serviceId: 'svc-1',
      keyTypeId: 'kt-1',
      purpose: 'old',
      managedIntegrationId: 'int-1',
    })

    const result = await updateCredential({
      credentialId: 'cred-1',
      organizationId: 'org-1',
      updates: { purpose: 'new' },
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(result).toEqual({ id: 'cred-1' })
    // 変更しない serviceId / keyTypeId を送ってきてもロックは発火しない
    expect(mocks.findFirstIntegrations).not.toHaveBeenCalled()
  })

  it('管理 Location とのリンクは解除できない', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'cred-1' })
    mocks.findFirstNhiLinks.mockResolvedValue({ id: 'link-1' })
    mocks.findFirstLocations.mockResolvedValue({ managedIntegrationId: 'int-1' })

    await expect(
      unlinkLocationFromCredential({
        credentialId: 'cred-1',
        locationId: 'loc-1',
        organizationId: 'org-1',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    ).rejects.toMatchObject({ code: 'MANAGED_BY_INTEGRATION' })
    expect(mocks.deleteFn).not.toHaveBeenCalled()
  })

  it('管理 Location は手動 Location として削除できない', async () => {
    mocks.findFirstLocations.mockResolvedValue({
      id: 'loc-1',
      integrationId: null,
      managedIntegrationId: 'int-1',
    })

    await expect(
      deleteManualLocation({
        locationId: 'loc-1',
        organizationId: 'org-1',
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
    ).rejects.toMatchObject({ code: 'MANAGED_BY_INTEGRATION' })
  })
})


describe('restoreManualLocation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.transaction.mockImplementation(async (fn: Function) => fn({ update: mocks.update }))
    mocks.updateSet.mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
  })

  it('アーカイブ済みの手動 Location を復元する', async () => {
    mocks.findFirstLocations
      .mockResolvedValueOnce({
        id: 'loc-1',
        organizationId: 'org-1',
        integrationId: null,
        serviceId: 'lsvc-1',
        identifier: 'test-key',
        archivedAt: new Date('2026-08-01T00:00:00Z'),
      })
      // 衝突チェック: 同一識別子の active 行なし
      .mockResolvedValueOnce(undefined)

    await restoreManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ archivedAt: null }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: AUDIT_ACTIONS.LOCATION_RESTORE, resourceId: 'loc-1' }),
      expect.anything(),
    )
  })

  it('同一識別子の active 行がある場合は DUPLICATE で拒否する', async () => {
    mocks.findFirstLocations
      .mockResolvedValueOnce({
        id: 'loc-1',
        organizationId: 'org-1',
        integrationId: null,
        serviceId: 'lsvc-1',
        identifier: 'test-key',
        archivedAt: new Date('2026-08-01T00:00:00Z'),
      })
      .mockResolvedValueOnce({ id: 'loc-2' })

    await expect(restoreManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })).rejects.toMatchObject({ code: 'DUPLICATE' })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('切断済みインテグレーション由来の Location は手動で復元できる', async () => {
    mocks.findFirstLocations
      .mockResolvedValueOnce({
        id: 'loc-1',
        organizationId: 'org-1',
        serviceId: 'svc-1',
        identifier: 'ident',
        integrationId: 'int-old',
        managedIntegrationId: null,
        archivedAt: new Date('2026-01-01T00:00:00Z'),
      })
    mocks.findFirstIntegrations.mockResolvedValueOnce({ status: 'disconnected' })

    await restoreManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })

    expect(mocks.updateSet).toHaveBeenCalledWith(expect.objectContaining({ archivedAt: null }))
  })

  it('スキャナ由来の Location は手動復元できない（SCANNER_MANAGED）', async () => {
    mocks.findFirstLocations.mockResolvedValueOnce({
      id: 'loc-1',
      organizationId: 'org-1',
      integrationId: 'int-1',
      serviceId: 'lsvc-1',
      identifier: 'test-key',
      archivedAt: new Date('2026-08-01T00:00:00Z'),
    })

    await expect(restoreManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })).rejects.toMatchObject({ code: 'SCANNER_MANAGED' })
  })

  it('アーカイブされていない Location は NOT_FOUND', async () => {
    mocks.findFirstLocations.mockResolvedValueOnce({
      id: 'loc-1',
      organizationId: 'org-1',
      integrationId: null,
      serviceId: 'lsvc-1',
      identifier: 'test-key',
      archivedAt: null,
    })

    await expect(restoreManualLocation({
      locationId: 'loc-1',
      organizationId: 'org-1',
      actor: { actorType: 'user', actorId: 'user-1' },
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
