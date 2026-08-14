import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AUDIT_ACTIONS } from '../audit-log-constants'

const mocks = vi.hoisted(() => ({
  findFirstPresets: vi.fn(),
  findFirstServices: vi.fn(),
  findFirstKeyTypes: vi.fn(),
  findFirstLocationTypes: vi.fn(),
  findFirstCredentials: vi.fn(),
  findFirstLocations: vi.fn(),
  findManyPresets: vi.fn(),
  findManyServices: vi.fn(),
  findManyKeyTypes: vi.fn(),
  findManyLocationTypes: vi.fn(),
  insertValues: vi.fn(),
  insert: vi.fn(),
  select: vi.fn(),
  selectLimit: vi.fn(),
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
      servicePresets: { findFirst: mocks.findFirstPresets, findMany: mocks.findManyPresets },
      services: { findFirst: mocks.findFirstServices, findMany: mocks.findManyServices },
      credentialKeyTypes: { findFirst: mocks.findFirstKeyTypes, findMany: mocks.findManyKeyTypes },
      locationTypes: { findFirst: mocks.findFirstLocationTypes, findMany: mocks.findManyLocationTypes },
      identityCredentials: { findFirst: mocks.findFirstCredentials },
      identityLocations: { findFirst: mocks.findFirstLocations },
    },
    insert: mocks.insert,
    update: mocks.update,
    delete: mocks.deleteFn,
    transaction: mocks.transaction,
    select: mocks.select,
  },
}))

vi.mock('../schema/service-presets', () => ({ servicePresets: {} }))
vi.mock('../schema/services', () => ({ services: {} }))
vi.mock('../schema/credential-key-types', () => ({ credentialKeyTypes: {} }))
vi.mock('../schema/location-types', () => ({ locationTypes: {} }))
vi.mock('../schema/credential-key-type-presets', () => ({ credentialKeyTypePresets: {} }))
vi.mock('../schema/location-type-presets', () => ({ locationTypePresets: {} }))
vi.mock('../schema/identity-credentials', () => ({ identityCredentials: {} }))
vi.mock('../schema/identity-locations', () => ({ identityLocations: {} }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))

import {
  getServicePresets,
  getActiveServices,
  activatePreset,
  deactivatePreset,
  createCustomService,
  renameCustomService,
  deleteCustomService,
  createCustomKeyType,
  deleteCustomKeyType,
  createCustomLocationType,
  deleteCustomLocationType,
  resolveServiceKeyType,
  resolveLocationType,
  validateServiceKeyTypeBelongsToOrg,
  validateLocationServiceTypeBelongsToOrg,
  autoActivateForIntegration,
  ServiceConfigError,
} from './service-config-service'

const actor = { actorType: 'user' as const, actorId: 'user-1' }

describe('getServicePresets', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('プリセット一覧とキータイプ / ロケーションタイプ・有効化状態を返す', async () => {
    mocks.findManyPresets.mockResolvedValue([
      {
        id: 'p-1',
        name: 'GitHub',
        iconUrl: null,
        integrationType: 'github',
        keyTypePresets: [{ id: 'ktp-1', name: 'PAT' }],
        locationTypePresets: [{ id: 'ltp-1', name: 'Repository Secret' }],
      },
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
        locationTypes: [{ id: 'ltp-1', name: 'Repository Secret' }],
      },
    ])
  })
})

describe('getActiveServices', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('有効なサービスとキータイプ / ロケーションタイプ一覧を返す', async () => {
    mocks.findManyServices.mockResolvedValue([
      {
        id: 'svc-1',
        name: 'GitHub',
        iconUrl: null,
        presetId: 'p-1',
        isActive: true,
        keyTypes: [{ id: 'kt-1', name: 'PAT', presetId: 'ktp-1' }],
        locationTypes: [{ id: 'lt-1', name: 'Repository Secret', presetId: 'ltp-1' }],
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
        locationTypes: [{ id: 'lt-1', name: 'Repository Secret', isPreset: true }],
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
    mocks.findFirstPresets.mockResolvedValue(undefined)

    await expect(activatePreset('org-1', 'p-1', actor))
      .rejects.toThrow(ServiceConfigError)
  })

  it('既に有効化済みの場合 DUPLICATE エラーを投げる', async () => {
    mocks.findFirstPresets.mockResolvedValue({
      id: 'p-1',
      name: 'GitHub',
      keyTypePresets: [],
      locationTypePresets: [],
    })
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', isActive: true, presetId: 'p-1' })

    await expect(activatePreset('org-1', 'p-1', actor))
      .rejects.toMatchObject({ code: 'DUPLICATE' })
  })

  it('新規プリセットを有効化し、サービス + キータイプ + ロケーションタイプを作成する', async () => {
    mocks.findFirstPresets.mockResolvedValue({
      id: 'p-1',
      name: 'GitHub',
      iconUrl: null,
      keyTypePresets: [
        { id: 'ktp-1', name: 'PAT' },
        { id: 'ktp-2', name: 'Deploy Key' },
      ],
      locationTypePresets: [
        { id: 'ltp-1', name: 'Repository Secret', key: 'github_repo_secret' },
      ],
    })
    mocks.findFirstServices.mockResolvedValue(undefined)

    const result = await activatePreset('org-1', 'p-1', actor)

    expect(result).toEqual({ serviceId: 'generated-id' })
    // insert: 1 (service) + 2 (key types) + 1 (location types)
    expect(mocks.insert).toHaveBeenCalledTimes(4)
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ presetId: 'ltp-1', name: 'Repository Secret', key: 'github_repo_secret' }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.SERVICE_PRESET_ACTIVATE,
        after: { presetName: 'GitHub', keyTypeCount: 2, locationTypeCount: 1 },
      }),
      expect.anything(),
    )
  })

  it('無効化済みのプリセットを再有効化する', async () => {
    mocks.findFirstPresets.mockResolvedValue({
      id: 'p-1',
      name: 'GitHub',
      keyTypePresets: [],
      locationTypePresets: [],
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
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.SERVICE_PRESET_ACTIVATE,
        after: expect.objectContaining({ reactivated: true }),
      }),
      expect.anything(),
    )
  })

  it('同時実行で unique 制約違反になった場合、相手の有効化結果を返す', async () => {
    mocks.findFirstPresets.mockResolvedValue({
      id: 'p-1',
      name: 'GitHub',
      keyTypePresets: [],
      locationTypePresets: [],
    })
    mocks.findFirstServices
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ id: 'svc-concurrent', isActive: true, presetId: 'p-1' })
    mocks.transaction.mockRejectedValue(Object.assign(new Error('duplicate key'), { code: '23505' }))

    const result = await activatePreset('org-1', 'p-1', actor)

    expect(result).toEqual({ serviceId: 'svc-concurrent' })
  })

  it('同名のカスタムサービスが存在する場合 DUPLICATE エラーを投げる', async () => {
    mocks.findFirstPresets.mockResolvedValue({
      id: 'p-1',
      name: 'Notion',
      keyTypePresets: [],
      locationTypePresets: [],
    })
    mocks.findFirstServices
      .mockResolvedValueOnce(undefined) // 有効化済みチェック
      .mockResolvedValueOnce(undefined) // 同時実行の相手（presetId 一致）は不在
      .mockResolvedValueOnce({ id: 'svc-custom', presetId: null, name: 'Notion' }) // 同名カスタム
    mocks.transaction.mockRejectedValue(Object.assign(new Error('duplicate key'), { code: '23505' }))

    await expect(activatePreset('org-1', 'p-1', actor))
      .rejects.toMatchObject({ code: 'DUPLICATE', message: expect.stringContaining('Notion') })
  })

  it('unique 違反の原因が特定できない場合は元のエラーを再送出する', async () => {
    mocks.findFirstPresets.mockResolvedValue({
      id: 'p-1',
      name: 'GitHub',
      keyTypePresets: [],
      locationTypePresets: [],
    })
    mocks.findFirstServices.mockResolvedValue(undefined)
    const raw = Object.assign(new Error('duplicate key'), { code: '23505' })
    mocks.transaction.mockRejectedValue(raw)

    await expect(activatePreset('org-1', 'p-1', actor)).rejects.toBe(raw)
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
          identityLocations: { findFirst: mocks.findFirstLocations },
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
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', organizationId: 'org-1' })
    mocks.findFirstCredentials.mockResolvedValue({ id: 'cred-1' })

    await expect(deactivatePreset('org-1', 'svc-1', actor))
      .rejects.toMatchObject({ code: 'IN_USE' })
  })

  it('location で使用中の場合 IN_USE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', organizationId: 'org-1' })
    mocks.findFirstCredentials.mockResolvedValue(undefined)
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-1' })

    await expect(deactivatePreset('org-1', 'svc-1', actor))
      .rejects.toMatchObject({ code: 'IN_USE' })
  })

  it('どちらでも未使用ならサービスを無効化する', async () => {
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', organizationId: 'org-1' })
    mocks.findFirstCredentials.mockResolvedValue(undefined)
    mocks.findFirstLocations.mockResolvedValue(undefined)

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

describe('renameCustomService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const updateWhereMock = vi.fn().mockResolvedValue(undefined)
    mocks.updateSet.mockReturnValue({ where: updateWhereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = { update: mocks.update }
      return fn(tx)
    })
  })

  it('プリセットサービスの場合 PRESET_IMMUTABLE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      presetId: 'p-1',
      name: 'GitHub',
    })

    await expect(renameCustomService('org-1', 'svc-1', 'New', actor))
      .rejects.toMatchObject({ code: 'PRESET_IMMUTABLE' })
  })

  it('名前が変わらない場合は更新せずに返す', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      presetId: null,
      name: 'Same',
    })

    const result = await renameCustomService('org-1', 'svc-1', 'Same', actor)

    expect(result).toEqual({ id: 'svc-1', name: 'Same' })
    expect(mocks.transaction).not.toHaveBeenCalled()
  })

  it('カスタムサービスの名前を変更する', async () => {
    mocks.findFirstServices
      .mockResolvedValueOnce({ id: 'svc-1', organizationId: 'org-1', presetId: null, name: 'Old' })
      .mockResolvedValueOnce(undefined)

    const result = await renameCustomService('org-1', 'svc-1', 'New', actor)

    expect(result).toEqual({ id: 'svc-1', name: 'New' })
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CUSTOM_SERVICE_UPDATE,
        before: { name: 'Old' },
        after: { name: 'New' },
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
          identityLocations: { findFirst: mocks.findFirstLocations },
        },
        delete: mocks.deleteFn,
      }
      return fn(tx)
    })
  })

  it('プリセットサービスの場合 PRESET_IMMUTABLE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      presetId: 'p-1',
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
    })
    mocks.findFirstCredentials.mockResolvedValue({ id: 'cred-1' })

    await expect(deleteCustomService('org-1', 'svc-1', actor))
      .rejects.toMatchObject({ code: 'IN_USE' })
  })

  it('location で使用中の場合 IN_USE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      presetId: null,
      name: 'Stripe',
    })
    mocks.findFirstCredentials.mockResolvedValue(undefined)
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-1' })

    await expect(deleteCustomService('org-1', 'svc-1', actor))
      .rejects.toMatchObject({ code: 'IN_USE' })
  })

  it('どちらでも未使用ならカスタムサービスを削除する', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      presetId: null,
      name: 'Stripe',
    })
    mocks.findFirstCredentials.mockResolvedValue(undefined)
    mocks.findFirstLocations.mockResolvedValue(undefined)

    await deleteCustomService('org-1', 'svc-1', actor)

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

describe('createCustomKeyType / createCustomLocationType', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.insertValues.mockReturnValue({ returning: vi.fn().mockResolvedValue([]) })
    mocks.insert.mockReturnValue({ values: mocks.insertValues })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = { insert: mocks.insert }
      return fn(tx)
    })
  })

  it('無効化されたサービスにはキータイプを追加できない', async () => {
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', organizationId: 'org-1', isActive: false })

    await expect(createCustomKeyType('org-1', 'svc-1', 'Webhook', actor))
      .rejects.toMatchObject({ code: 'INACTIVE_SERVICE' })
  })

  it('カスタムキータイプを作成する', async () => {
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', organizationId: 'org-1', isActive: true })
    mocks.findFirstKeyTypes.mockResolvedValue(undefined)

    const result = await createCustomKeyType('org-1', 'svc-1', 'Webhook', actor)

    expect(result).toEqual({ id: 'generated-id', name: 'Webhook' })
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CUSTOM_KEY_TYPE_CREATE,
        after: { serviceId: 'svc-1', name: 'Webhook' },
      }),
      expect.anything(),
    )
  })

  it('カスタムロケーションタイプを作成する（key は null）', async () => {
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', organizationId: 'org-1', isActive: true })
    mocks.findFirstLocationTypes.mockResolvedValue(undefined)

    const result = await createCustomLocationType('org-1', 'svc-1', 'KV エントリ', actor)

    expect(result).toEqual({ id: 'generated-id', name: 'KV エントリ' })
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ presetId: null, key: null, name: 'KV エントリ' }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.CUSTOM_LOCATION_TYPE_CREATE,
        after: { serviceId: 'svc-1', name: 'KV エントリ' },
      }),
      expect.anything(),
    )
  })

  it('同名のロケーションタイプが存在する場合 DUPLICATE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', organizationId: 'org-1', isActive: true })
    mocks.findFirstLocationTypes.mockResolvedValue({ id: 'lt-1', name: 'KV エントリ' })

    await expect(createCustomLocationType('org-1', 'svc-1', 'KV エントリ', actor))
      .rejects.toMatchObject({ code: 'DUPLICATE' })
  })
})

describe('deleteCustomKeyType / deleteCustomLocationType', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.deleteWhere.mockResolvedValue(undefined)
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = {
        query: {
          identityCredentials: { findFirst: mocks.findFirstCredentials },
          identityLocations: { findFirst: mocks.findFirstLocations },
        },
        delete: mocks.deleteFn,
      }
      return fn(tx)
    })
  })

  it('別サービス配下のキータイプの場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstKeyTypes.mockResolvedValue({
      id: 'kt-1',
      presetId: null,
      name: 'Webhook',
      serviceId: 'svc-other',
      service: { organizationId: 'org-1' },
    })

    await expect(deleteCustomKeyType('org-1', 'svc-1', 'kt-1', actor))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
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

    expect(mocks.deleteFn).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: AUDIT_ACTIONS.CUSTOM_KEY_TYPE_DELETE }),
      expect.anything(),
    )
  })

  it('プリセットロケーションタイプの場合 PRESET_IMMUTABLE エラーを投げる', async () => {
    mocks.findFirstLocationTypes.mockResolvedValue({
      id: 'lt-1',
      presetId: 'ltp-1',
      name: 'Repository Secret',
      serviceId: 'svc-1',
      service: { organizationId: 'org-1' },
    })

    await expect(deleteCustomLocationType('org-1', 'svc-1', 'lt-1', actor))
      .rejects.toMatchObject({ code: 'PRESET_IMMUTABLE' })
  })

  it('location で使用中のロケーションタイプは IN_USE エラーを投げる', async () => {
    mocks.findFirstLocationTypes.mockResolvedValue({
      id: 'lt-1',
      presetId: null,
      name: 'KV エントリ',
      serviceId: 'svc-1',
      service: { organizationId: 'org-1' },
    })
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-1' })

    await expect(deleteCustomLocationType('org-1', 'svc-1', 'lt-1', actor))
      .rejects.toMatchObject({ code: 'IN_USE' })
  })

  it('カスタムロケーションタイプを削除する', async () => {
    mocks.findFirstLocationTypes.mockResolvedValue({
      id: 'lt-1',
      presetId: null,
      name: 'KV エントリ',
      serviceId: 'svc-1',
      service: { organizationId: 'org-1' },
    })
    mocks.findFirstLocations.mockResolvedValue(undefined)

    await deleteCustomLocationType('org-1', 'svc-1', 'lt-1', actor)

    expect(mocks.deleteFn).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: AUDIT_ACTIONS.CUSTOM_LOCATION_TYPE_DELETE }),
      expect.anything(),
    )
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

describe('resolveLocationType', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // db.select().from().innerJoin().where().limit() のチェーンをモック
    const whereMock = vi.fn().mockReturnValue({ limit: mocks.selectLimit })
    const innerJoinMock = vi.fn().mockReturnValue({ where: whereMock })
    const fromMock = vi.fn().mockReturnValue({ innerJoin: innerJoinMock })
    mocks.select.mockReturnValue({ from: fromMock })
  })

  it('組織内で解決できない場合 null を返す', async () => {
    mocks.selectLimit.mockResolvedValue([])

    const result = await resolveLocationType('org-1', 'github_repo_secret')

    expect(result).toBeNull()
  })

  it('組織のアクティブなサービス配下のタイプを解決する', async () => {
    mocks.selectLimit.mockResolvedValue([{ serviceId: 'svc-1', typeId: 't-1' }])

    const result = await resolveLocationType('org-1', 'github_repo_secret')

    expect(result).toEqual({ serviceId: 'svc-1', typeId: 't-1' })
  })
})

describe('validate*BelongsToOrg', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('キータイプがサービスに属さない場合 TENANT_MISMATCH エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', keyTypes: [{ id: 'kt-other' }] })

    await expect(validateServiceKeyTypeBelongsToOrg('org-1', 'svc-1', 'kt-1'))
      .rejects.toMatchObject({ code: 'TENANT_MISMATCH' })
  })

  it('ロケーションタイプが正しく紐づく場合はエラーを投げない', async () => {
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', locationTypes: [{ id: 'lt-1' }] })

    await expect(validateLocationServiceTypeBelongsToOrg('org-1', 'svc-1', 'lt-1'))
      .resolves.toBeUndefined()
  })

  it('サービスが見つからない場合 TENANT_MISMATCH エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue(undefined)

    await expect(validateLocationServiceTypeBelongsToOrg('org-1', 'svc-1', 'lt-1'))
      .rejects.toMatchObject({ code: 'TENANT_MISMATCH' })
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
    mocks.findFirstPresets.mockResolvedValue(undefined)

    const result = await autoActivateForIntegration('org-1', 'unknown', actor)

    expect(result).toBeNull()
  })

  it('既に有効化済みの場合 null を返す', async () => {
    mocks.findFirstPresets.mockResolvedValue({
      id: 'p-1',
      integrationType: 'github',
      keyTypePresets: [],
      locationTypePresets: [],
    })
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', isActive: true, presetId: 'p-1' })

    const result = await autoActivateForIntegration('org-1', 'github', actor)

    expect(result).toBeNull()
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it('既に有効化済みでも、プリセットに後から追加されたキータイプ / ロケーションタイプを補充する', async () => {
    mocks.findFirstPresets.mockResolvedValue({
      id: 'p-1',
      integrationType: 'github',
      keyTypePresets: [{ id: 'ktp-new', name: 'New Key Type' }],
      locationTypePresets: [{ id: 'ltp-new', name: 'Codespaces Secret', key: 'github_codespaces_secret' }],
    })
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', isActive: true, presetId: 'p-1' })
    mocks.findManyKeyTypes.mockResolvedValue([])
    mocks.findManyLocationTypes.mockResolvedValue([])
    const onConflictMock = vi.fn().mockResolvedValue(undefined)
    mocks.insertValues.mockReturnValue({ onConflictDoNothing: onConflictMock })

    const result = await autoActivateForIntegration('org-1', 'github', actor)

    expect(result).toBeNull()
    // insert: key types 1 バッチ + location types 1 バッチ
    expect(mocks.insert).toHaveBeenCalledTimes(2)
    expect(mocks.insertValues).toHaveBeenCalledWith([
      expect.objectContaining({ presetId: 'ktp-new', name: 'New Key Type' }),
    ])
    expect(mocks.insertValues).toHaveBeenCalledWith([
      expect.objectContaining({ presetId: 'ltp-new', key: 'github_codespaces_secret' }),
    ])
    expect(onConflictMock).toHaveBeenCalledTimes(2)
  })

  it('未有効化のプリセットを自動有効化する', async () => {
    mocks.findFirstPresets.mockResolvedValue({
      id: 'p-1',
      name: 'GitHub',
      integrationType: 'github',
      keyTypePresets: [{ id: 'ktp-1', name: 'PAT' }],
      locationTypePresets: [{ id: 'ltp-1', name: 'Repository Secret', key: 'github_repo_secret' }],
    })
    mocks.findFirstServices.mockResolvedValue(undefined)

    const result = await autoActivateForIntegration('org-1', 'github', actor)

    expect(result).toEqual({ serviceId: 'generated-id' })
  })
})
