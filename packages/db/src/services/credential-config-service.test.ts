import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AUDIT_ACTIONS } from '../audit-log-constants'

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findFirstServices: vi.fn(),
  findFirstKeyTypes: vi.fn(),
  findFirstCredentials: vi.fn(),
  findMany: vi.fn(),
  findManyServices: vi.fn(),
  insertValues: vi.fn(),
  insert: vi.fn(),
  updateSet: vi.fn(),
  update: vi.fn(),
  deleteWhere: vi.fn(),
  deleteFn: vi.fn(),
  transaction: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  createId: vi.fn().mockReturnValue('generated-id'),
}))

vi.mock('../index', () => ({
  db: {
    query: {
      credentialServicePresets: { findFirst: mocks.findFirst, findMany: mocks.findMany },
      credentialServices: { findFirst: mocks.findFirstServices, findMany: mocks.findManyServices },
      credentialKeyTypes: { findFirst: mocks.findFirstKeyTypes },
      identityCredentials: { findFirst: mocks.findFirstCredentials },
    },
    insert: mocks.insert,
    update: mocks.update,
    delete: mocks.deleteFn,
    transaction: mocks.transaction,
  },
}))

vi.mock('../schema/credential-service-presets', () => ({ credentialServicePresets: {} }))
vi.mock('../schema/credential-key-type-presets', () => ({ credentialKeyTypePresets: {} }))
vi.mock('../schema/credential-services', () => ({ credentialServices: {} }))
vi.mock('../schema/credential-key-types', () => ({ credentialKeyTypes: {} }))
vi.mock('../schema/identity-credentials', () => ({ identityCredentials: {} }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))

import {
  getServicePresets,
  getActiveServices,
  activatePreset,
  deactivatePreset,
  createCustomService,
  deleteCustomService,
  createCustomKeyType,
  deleteCustomKeyType,
  autoActivateForIntegration,
  resolveServiceKeyType,
  CredentialConfigError,
} from './credential-config-service'

const actor = { actorType: 'user' as const, actorId: 'user-1' }

describe('getServicePresets', () => {
  it('プリセット一覧と有効化状態を返す', async () => {
    mocks.findMany.mockResolvedValue([
      { id: 'p-1', name: 'GitHub', iconUrl: null, integrationType: 'github', keyTypePresets: [{ id: 'ktp-1', name: 'PAT' }] },
    ])
    mocks.findManyServices.mockResolvedValue([
      { presetId: 'p-1', isActive: true },
    ])

    const result = await getServicePresets('org-1')

    expect(result).toEqual([
      {
        id: 'p-1',
        name: 'GitHub',
        iconUrl: null,
        integrationType: 'github',
        isActivated: true,
        keyTypes: [{ id: 'ktp-1', name: 'PAT' }],
      },
    ])
  })
})

describe('getActiveServices', () => {
  it('有効なサービスとキータイプ一覧を返す', async () => {
    mocks.findManyServices.mockResolvedValue([
      {
        id: 'svc-1',
        name: 'GitHub',
        iconUrl: null,
        presetId: 'p-1',
        isActive: true,
        keyTypes: [{ id: 'kt-1', name: 'PAT', presetId: 'ktp-1' }],
      },
    ])

    const result = await getActiveServices('org-1')

    expect(result).toEqual([
      {
        id: 'svc-1',
        name: 'GitHub',
        iconUrl: null,
        isPreset: true,
        isActive: true,
        keyTypes: [{ id: 'kt-1', name: 'PAT', isPreset: true }],
      },
    ])
  })
})

describe('activatePreset', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.insertValues.mockReturnValue({ returning: vi.fn().mockResolvedValue([]) })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = { insert: mocks.insert }
      return fn(tx)
    })
  })

  it('プリセットが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    await expect(activatePreset('org-1', 'p-1', actor))
      .rejects.toThrow(CredentialConfigError)
  })

  it('既に有効化済みの場合 DUPLICATE エラーを投げる', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'p-1',
      name: 'GitHub',
      keyTypePresets: [],
    })
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', isActive: true, presetId: 'p-1' })

    await expect(activatePreset('org-1', 'p-1', actor))
      .rejects.toMatchObject({ code: 'DUPLICATE' })
  })

  it('無効化済みのプリセットを再有効化する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'p-1',
      name: 'GitHub',
      keyTypePresets: [],
    })
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', isActive: false, presetId: 'p-1' })
    const updateWhereMock = vi.fn().mockResolvedValue(undefined)
    mocks.updateSet.mockReturnValue({ where: updateWhereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = { update: mocks.update }
      return fn(tx)
    })

    const result = await activatePreset('org-1', 'p-1', actor)

    expect(result).toEqual({ serviceId: 'svc-1' })
    expect(mocks.transaction).toHaveBeenCalledTimes(1)
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.SERVICE_PRESET_ACTIVATE,
        after: expect.objectContaining({ reactivated: true }),
      }),
      expect.anything(),
    )
  })

  it('新規プリセットを有効化し、サービスとキータイプを作成する', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'p-1',
      name: 'GitHub',
      iconUrl: null,
      keyTypePresets: [
        { id: 'ktp-1', name: 'PAT' },
        { id: 'ktp-2', name: 'Deploy Key' },
      ],
    })
    mocks.findFirstServices.mockResolvedValue(undefined)

    const result = await activatePreset('org-1', 'p-1', actor)

    expect(result).toEqual({ serviceId: 'generated-id' })
    // insert: 1 (service) + 2 (key types)
    expect(mocks.insert).toHaveBeenCalledTimes(3)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.SERVICE_PRESET_ACTIVATE,
        after: { presetName: 'GitHub', keyTypeCount: 2 },
      }),
      expect.anything(),
    )
  })
})

describe('deactivatePreset', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const updateWhereMock = vi.fn().mockResolvedValue(undefined)
    mocks.updateSet.mockReturnValue({ where: updateWhereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = {
        query: {
          identityCredentials: { findFirst: mocks.findFirstCredentials },
        },
        update: mocks.update,
      }
      return fn(tx)
    })
  })

  it('サービスが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue(undefined)

    await expect(deactivatePreset('org-1', 'svc-1', actor))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('credential で使用中の場合 IN_USE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      keyTypes: [{ id: 'kt-1' }],
    })
    mocks.findFirstCredentials.mockResolvedValue({ id: 'cred-1' })

    await expect(deactivatePreset('org-1', 'svc-1', actor))
      .rejects.toMatchObject({ code: 'IN_USE' })
  })

  it('サービスを無効化する', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      keyTypes: [{ id: 'kt-1' }],
    })
    mocks.findFirstCredentials.mockResolvedValue(undefined)

    await deactivatePreset('org-1', 'svc-1', actor)

    expect(mocks.transaction).toHaveBeenCalledTimes(1)
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.SERVICE_PRESET_DEACTIVATE,
      }),
      expect.anything(),
    )
  })
})

describe('createCustomService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.insertValues.mockReturnValue({ returning: vi.fn().mockResolvedValue([]) })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = { insert: mocks.insert }
      return fn(tx)
    })
  })

  it('同名のサービスが存在する場合 DUPLICATE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', name: 'Stripe' })

    await expect(createCustomService('org-1', 'Stripe', actor))
      .rejects.toMatchObject({ code: 'DUPLICATE' })
  })

  it('カスタムサービスを作成する', async () => {
    mocks.findFirstServices.mockResolvedValue(undefined)

    const result = await createCustomService('org-1', 'Stripe', actor)

    expect(result).toEqual({ id: 'generated-id', name: 'Stripe' })
    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CUSTOM_SERVICE_CREATE,
        after: { name: 'Stripe' },
      }),
      expect.anything(),
    )
  })
})

describe('deleteCustomService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.deleteWhere.mockResolvedValue(undefined)
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = {
        query: {
          identityCredentials: { findFirst: mocks.findFirstCredentials },
        },
        delete: mocks.deleteFn,
      }
      return fn(tx)
    })
  })

  it('サービスが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue(undefined)

    await expect(deleteCustomService('org-1', 'svc-1', actor))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('プリセットサービスの場合 PRESET_IMMUTABLE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      presetId: 'p-1',
      keyTypes: [],
    })

    await expect(deleteCustomService('org-1', 'svc-1', actor))
      .rejects.toMatchObject({ code: 'PRESET_IMMUTABLE' })
  })

  it('credential で使用中の場合 IN_USE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      presetId: null,
      name: 'Stripe',
      keyTypes: [{ id: 'kt-1' }],
    })
    mocks.findFirstCredentials.mockResolvedValue({ id: 'cred-1' })

    await expect(deleteCustomService('org-1', 'svc-1', actor))
      .rejects.toMatchObject({ code: 'IN_USE' })
  })

  it('カスタムサービスを削除する', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      presetId: null,
      name: 'Stripe',
      keyTypes: [],
    })
    mocks.findFirstCredentials.mockResolvedValue(undefined)

    await deleteCustomService('org-1', 'svc-1', actor)

    expect(mocks.transaction).toHaveBeenCalledTimes(1)
    expect(mocks.deleteFn).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CUSTOM_SERVICE_DELETE,
        before: { name: 'Stripe' },
      }),
      expect.anything(),
    )
  })
})

describe('createCustomKeyType', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.insertValues.mockReturnValue({ returning: vi.fn().mockResolvedValue([]) })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = { insert: mocks.insert }
      return fn(tx)
    })
  })

  it('サービスが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue(undefined)

    await expect(createCustomKeyType('org-1', 'svc-1', 'Webhook', actor))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('無効化されたサービスの場合 INACTIVE_SERVICE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      isActive: false,
    })

    await expect(createCustomKeyType('org-1', 'svc-1', 'Webhook', actor))
      .rejects.toMatchObject({ code: 'INACTIVE_SERVICE' })
  })

  it('同名のキータイプが存在する場合 DUPLICATE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      isActive: true,
    })
    mocks.findFirstKeyTypes.mockResolvedValue({ id: 'kt-1', name: 'Webhook' })

    await expect(createCustomKeyType('org-1', 'svc-1', 'Webhook', actor))
      .rejects.toMatchObject({ code: 'DUPLICATE' })
  })

  it('カスタムキータイプを作成する', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      isActive: true,
    })
    mocks.findFirstKeyTypes.mockResolvedValue(undefined)

    const result = await createCustomKeyType('org-1', 'svc-1', 'Webhook', actor)

    expect(result).toEqual({ id: 'generated-id', name: 'Webhook' })
    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CUSTOM_KEY_TYPE_CREATE,
        after: { serviceId: 'svc-1', name: 'Webhook' },
      }),
      expect.anything(),
    )
  })
})

describe('deleteCustomKeyType', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.deleteWhere.mockResolvedValue(undefined)
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = {
        query: {
          identityCredentials: { findFirst: mocks.findFirstCredentials },
        },
        delete: mocks.deleteFn,
      }
      return fn(tx)
    })
  })

  it('キータイプが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstKeyTypes.mockResolvedValue(undefined)

    await expect(deleteCustomKeyType('org-1', 'svc-1', 'kt-1', actor))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('別組織のキータイプの場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstKeyTypes.mockResolvedValue({
      id: 'kt-1',
      presetId: null,
      name: 'Webhook',
      serviceId: 'svc-1',
      service: { organizationId: 'org-other' },
    })

    await expect(deleteCustomKeyType('org-1', 'svc-1', 'kt-1', actor))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('プリセットキータイプの場合 PRESET_IMMUTABLE エラーを投げる', async () => {
    mocks.findFirstKeyTypes.mockResolvedValue({
      id: 'kt-1',
      presetId: 'ktp-1',
      name: 'PAT',
      serviceId: 'svc-1',
      service: { organizationId: 'org-1' },
    })

    await expect(deleteCustomKeyType('org-1', 'svc-1', 'kt-1', actor))
      .rejects.toMatchObject({ code: 'PRESET_IMMUTABLE' })
  })

  it('credential で使用中の場合 IN_USE エラーを投げる', async () => {
    mocks.findFirstKeyTypes.mockResolvedValue({
      id: 'kt-1',
      presetId: null,
      name: 'Webhook',
      serviceId: 'svc-1',
      service: { organizationId: 'org-1' },
    })
    mocks.findFirstCredentials.mockResolvedValue({ id: 'cred-1' })

    await expect(deleteCustomKeyType('org-1', 'svc-1', 'kt-1', actor))
      .rejects.toMatchObject({ code: 'IN_USE' })
  })

  it('カスタムキータイプを削除する', async () => {
    mocks.findFirstKeyTypes.mockResolvedValue({
      id: 'kt-1',
      presetId: null,
      name: 'Webhook',
      serviceId: 'svc-1',
      service: { organizationId: 'org-1' },
    })
    mocks.findFirstCredentials.mockResolvedValue(undefined)

    await deleteCustomKeyType('org-1', 'svc-1', 'kt-1', actor)

    expect(mocks.transaction).toHaveBeenCalledTimes(1)
    expect(mocks.deleteFn).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CUSTOM_KEY_TYPE_DELETE,
        before: { name: 'Webhook', serviceId: 'svc-1' },
      }),
      expect.anything(),
    )
  })
})

describe('autoActivateForIntegration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.insertValues.mockReturnValue({ returning: vi.fn().mockResolvedValue([]) })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
    const updateWhereMock = vi.fn().mockResolvedValue(undefined)
    mocks.updateSet.mockReturnValue({ where: updateWhereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = { insert: mocks.insert, update: mocks.update }
      return fn(tx)
    })
  })

  it('対応するプリセットがない場合 null を返す', async () => {
    mocks.findFirst.mockResolvedValue(undefined)

    const result = await autoActivateForIntegration('org-1', 'unknown', actor)

    expect(result).toBeNull()
  })

  it('既に有効化済みの場合 null を返す', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'p-1', integrationType: 'github' })
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', isActive: true, presetId: 'p-1' })

    const result = await autoActivateForIntegration('org-1', 'github', actor)

    expect(result).toBeNull()
  })

  it('無効化済みのプリセットを再有効化する', async () => {
    mocks.findFirst.mockResolvedValue({ id: 'p-1', name: 'GitHub', integrationType: 'github' })
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', isActive: false, presetId: 'p-1' })

    const result = await autoActivateForIntegration('org-1', 'github', actor)

    expect(result).toEqual({ serviceId: 'svc-1' })
    expect(mocks.transaction).toHaveBeenCalledTimes(1)
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.SERVICE_PRESET_ACTIVATE,
        after: expect.objectContaining({ reactivated: true }),
      }),
      expect.anything(),
    )
  })

  it('未有効化のプリセットを自動有効化する', async () => {
    // autoActivateForIntegration 内の findFirst (credentialServicePresets)
    mocks.findFirst.mockResolvedValueOnce({ id: 'p-1', integrationType: 'github' })
    // autoActivateForIntegration 内の findFirstServices チェック
    mocks.findFirstServices.mockResolvedValueOnce(undefined)
    // activatePreset 内の findFirst (credentialServicePresets)
    mocks.findFirst.mockResolvedValueOnce({
      id: 'p-1',
      name: 'GitHub',
      iconUrl: null,
      keyTypePresets: [{ id: 'ktp-1', name: 'PAT' }],
    })
    // activatePreset 内の findFirstServices チェック
    mocks.findFirstServices.mockResolvedValueOnce(undefined)

    const result = await autoActivateForIntegration('org-1', 'github', actor)

    expect(result).toEqual({ serviceId: 'generated-id' })
  })
})

describe('resolveServiceKeyType', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('サービスが存在しない場合 null を返す', async () => {
    mocks.findFirstServices.mockResolvedValue(undefined)

    const result = await resolveServiceKeyType('org-1', 'GitHub', 'PAT')

    expect(result).toBeNull()
  })

  it('isActive: false のサービスの場合 null を返す', async () => {
    // resolveServiceKeyType は isActive: true の条件でクエリするため、
    // 非アクティブなサービスは findFirst で見つからない
    mocks.findFirstServices.mockResolvedValue(undefined)

    const result = await resolveServiceKeyType('org-1', 'GitHub', 'PAT')

    expect(result).toBeNull()
  })

  it('キータイプ名が一致しない場合 null を返す', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      name: 'GitHub',
      isActive: true,
      keyTypes: [{ id: 'kt-1', name: 'PAT' }],
    })

    const result = await resolveServiceKeyType('org-1', 'GitHub', 'Deploy Key')

    expect(result).toBeNull()
  })

  it('正常にサービスとキータイプを解決する', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      name: 'GitHub',
      isActive: true,
      keyTypes: [
        { id: 'kt-1', name: 'PAT' },
        { id: 'kt-2', name: 'Deploy Key' },
      ],
    })

    const result = await resolveServiceKeyType('org-1', 'GitHub', 'Deploy Key')

    expect(result).toEqual({ serviceId: 'svc-1', keyTypeId: 'kt-2' })
  })
})
