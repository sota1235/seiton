import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AUDIT_ACTIONS } from '../audit-log-constants'

const mocks = vi.hoisted(() => ({
  findFirstPresets: vi.fn(),
  findFirstServices: vi.fn(),
  findFirstTypes: vi.fn(),
  findFirstLocations: vi.fn(),
  findManyPresets: vi.fn(),
  findManyServices: vi.fn(),
  findManyTypes: vi.fn(),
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
      locationServicePresets: { findFirst: mocks.findFirstPresets, findMany: mocks.findManyPresets },
      locationServices: { findFirst: mocks.findFirstServices, findMany: mocks.findManyServices },
      locationTypes: { findFirst: mocks.findFirstTypes, findMany: mocks.findManyTypes },
      identityLocations: { findFirst: mocks.findFirstLocations },
    },
    insert: mocks.insert,
    update: mocks.update,
    delete: mocks.deleteFn,
    transaction: mocks.transaction,
    select: mocks.select,
  },
}))

vi.mock('../schema/location-service-presets', () => ({ locationServicePresets: {} }))
vi.mock('../schema/location-type-presets', () => ({ locationTypePresets: {} }))
vi.mock('../schema/location-services', () => ({ locationServices: {} }))
vi.mock('../schema/location-types', () => ({ locationTypes: {} }))
vi.mock('../schema/identity-locations', () => ({ identityLocations: {} }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))

import {
  getLocationServicePresets,
  getActiveLocationServices,
  activateLocationPreset,
  deactivateLocationPreset,
  createCustomLocationService,
  renameCustomLocationService,
  deleteCustomLocationService,
  createCustomLocationType,
  deleteCustomLocationType,
  resolveLocationType,
  validateLocationServiceTypeBelongsToOrg,
  autoActivateLocationForIntegration,
  LocationConfigError,
} from './location-config-service'

const actor = { actorType: 'user' as const, actorId: 'user-1' }

describe('getLocationServicePresets', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('プリセット一覧と有効化状態を返す', async () => {
    mocks.findManyPresets.mockResolvedValue([
      { id: 'p-1', name: 'GitHub', integrationType: 'github', typePresets: [{ id: 'tp-1', name: 'Repository Secret' }] },
    ])
    mocks.findManyServices.mockResolvedValue([
      { presetId: 'p-1', isActive: true },
    ])

    const result = await getLocationServicePresets('org-1')

    expect(result).toEqual([
      {
        id: 'p-1',
        name: 'GitHub',
        integrationType: 'github',
        isActivated: true,
        types: [{ id: 'tp-1', name: 'Repository Secret' }],
      },
    ])
  })
})

describe('getActiveLocationServices', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('有効なサービスとタイプ一覧を返す', async () => {
    mocks.findManyServices.mockResolvedValue([
      {
        id: 'svc-1',
        name: 'GitHub',
        presetId: 'p-1',
        isActive: true,
        types: [{ id: 't-1', name: 'Repository Secret', presetId: 'tp-1' }],
      },
    ])

    const result = await getActiveLocationServices('org-1')

    expect(result).toEqual([
      {
        id: 'svc-1',
        name: 'GitHub',
        isPreset: true,
        isActive: true,
        types: [{ id: 't-1', name: 'Repository Secret', isPreset: true }],
      },
    ])
  })
})

describe('activateLocationPreset', () => {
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

    await expect(activateLocationPreset('org-1', 'p-1', actor))
      .rejects.toThrow(LocationConfigError)
  })

  it('既に有効化済みの場合 DUPLICATE エラーを投げる', async () => {
    mocks.findFirstPresets.mockResolvedValue({
      id: 'p-1',
      name: 'GitHub',
      typePresets: [],
    })
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', isActive: true, presetId: 'p-1' })

    await expect(activateLocationPreset('org-1', 'p-1', actor))
      .rejects.toMatchObject({ code: 'DUPLICATE' })
  })

  it('無効化済みのプリセットを再有効化する', async () => {
    mocks.findFirstPresets.mockResolvedValue({
      id: 'p-1',
      name: 'GitHub',
      typePresets: [],
    })
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', isActive: false, presetId: 'p-1' })
    const updateWhereMock = vi.fn().mockResolvedValue(undefined)
    mocks.updateSet.mockReturnValue({ where: updateWhereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = { update: mocks.update }
      return fn(tx)
    })

    const result = await activateLocationPreset('org-1', 'p-1', actor)

    expect(result).toEqual({ serviceId: 'svc-1' })
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.LOCATION_SERVICE_PRESET_ACTIVATE,
        after: expect.objectContaining({ reactivated: true }),
      }),
      expect.anything(),
    )
  })

  it('同時実行で unique 制約違反になった場合、相手の有効化結果を返す', async () => {
    mocks.findFirstPresets.mockResolvedValue({
      id: 'p-1',
      name: 'GitHub',
      typePresets: [],
    })
    // 事前チェック時は未有効化、INSERT 時に相手が先に有効化
    mocks.findFirstServices
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ id: 'svc-concurrent', isActive: true, presetId: 'p-1' })
    mocks.transaction.mockRejectedValue(Object.assign(new Error('duplicate key'), { code: '23505' }))

    const result = await activateLocationPreset('org-1', 'p-1', actor)

    expect(result).toEqual({ serviceId: 'svc-concurrent' })
  })

  it('新規プリセットを有効化し、サービスとタイプを作成する（key をコピー）', async () => {
    mocks.findFirstPresets.mockResolvedValue({
      id: 'p-1',
      name: 'GitHub',
      typePresets: [
        { id: 'tp-1', name: 'Repository Secret', key: 'github_repo_secret' },
        { id: 'tp-2', name: 'Repository', key: 'github_repo' },
      ],
    })
    mocks.findFirstServices.mockResolvedValue(undefined)

    const result = await activateLocationPreset('org-1', 'p-1', actor)

    expect(result).toEqual({ serviceId: 'generated-id' })
    // insert: 1 (service) + 2 (types)
    expect(mocks.insert).toHaveBeenCalledTimes(3)
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ presetId: 'tp-1', name: 'Repository Secret', key: 'github_repo_secret' }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.LOCATION_SERVICE_PRESET_ACTIVATE,
        after: { presetName: 'GitHub', typeCount: 2 },
      }),
      expect.anything(),
    )
  })
})

describe('deactivateLocationPreset', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    const updateWhereMock = vi.fn().mockResolvedValue(undefined)
    mocks.updateSet.mockReturnValue({ where: updateWhereMock })
    mocks.update.mockReturnValue({ set: mocks.updateSet })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = {
        query: {
          identityLocations: { findFirst: mocks.findFirstLocations },
        },
        update: mocks.update,
      }
      return fn(tx)
    })
  })

  it('サービスが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue(undefined)

    await expect(deactivateLocationPreset('org-1', 'svc-1', actor))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('location で使用中の場合 IN_USE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
    })
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-1' })

    await expect(deactivateLocationPreset('org-1', 'svc-1', actor))
      .rejects.toMatchObject({ code: 'IN_USE' })
  })

  it('サービスを無効化する', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
    })
    mocks.findFirstLocations.mockResolvedValue(undefined)

    await deactivateLocationPreset('org-1', 'svc-1', actor)

    expect(mocks.transaction).toHaveBeenCalledTimes(1)
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.LOCATION_SERVICE_PRESET_DEACTIVATE,
      }),
      expect.anything(),
    )
  })
})

describe('createCustomLocationService', () => {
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
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', name: '社内 Vault' })

    await expect(createCustomLocationService('org-1', '社内 Vault', actor))
      .rejects.toMatchObject({ code: 'DUPLICATE' })
  })

  it('カスタムサービスを作成する', async () => {
    mocks.findFirstServices.mockResolvedValue(undefined)

    const result = await createCustomLocationService('org-1', '社内 Vault', actor)

    expect(result).toEqual({ id: 'generated-id', name: '社内 Vault' })
    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.LOCATION_CUSTOM_SERVICE_CREATE,
        after: { name: '社内 Vault' },
      }),
      expect.anything(),
    )
  })
})

describe('renameCustomLocationService', () => {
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

  it('サービスが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue(undefined)

    await expect(renameCustomLocationService('org-1', 'svc-1', 'New', actor))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('プリセットサービスの場合 PRESET_IMMUTABLE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      presetId: 'p-1',
      name: 'GitHub',
    })

    await expect(renameCustomLocationService('org-1', 'svc-1', 'New', actor))
      .rejects.toMatchObject({ code: 'PRESET_IMMUTABLE' })
  })

  it('同名のサービスが既に存在する場合 DUPLICATE エラーを投げる', async () => {
    mocks.findFirstServices
      .mockResolvedValueOnce({ id: 'svc-1', organizationId: 'org-1', presetId: null, name: 'Old' })
      .mockResolvedValueOnce({ id: 'svc-2', name: 'New' })

    await expect(renameCustomLocationService('org-1', 'svc-1', 'New', actor))
      .rejects.toMatchObject({ code: 'DUPLICATE' })
  })

  it('名前が変わらない場合は更新せずに返す', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      presetId: null,
      name: 'Same',
    })

    const result = await renameCustomLocationService('org-1', 'svc-1', 'Same', actor)

    expect(result).toEqual({ id: 'svc-1', name: 'Same' })
    expect(mocks.transaction).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('カスタムサービスの名前を変更する', async () => {
    mocks.findFirstServices
      .mockResolvedValueOnce({ id: 'svc-1', organizationId: 'org-1', presetId: null, name: 'Old' })
      .mockResolvedValueOnce(undefined)

    const result = await renameCustomLocationService('org-1', 'svc-1', 'New', actor)

    expect(result).toEqual({ id: 'svc-1', name: 'New' })
    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.LOCATION_CUSTOM_SERVICE_UPDATE,
        before: { name: 'Old' },
        after: { name: 'New' },
      }),
      expect.anything(),
    )
  })
})

describe('deleteCustomLocationService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.deleteWhere.mockResolvedValue(undefined)
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = {
        query: {
          identityLocations: { findFirst: mocks.findFirstLocations },
        },
        delete: mocks.deleteFn,
      }
      return fn(tx)
    })
  })

  it('サービスが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue(undefined)

    await expect(deleteCustomLocationService('org-1', 'svc-1', actor))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('プリセットサービスの場合 PRESET_IMMUTABLE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      presetId: 'p-1',
    })

    await expect(deleteCustomLocationService('org-1', 'svc-1', actor))
      .rejects.toMatchObject({ code: 'PRESET_IMMUTABLE' })
  })

  it('location で使用中の場合 IN_USE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      presetId: null,
      name: '社内 Vault',
    })
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-1' })

    await expect(deleteCustomLocationService('org-1', 'svc-1', actor))
      .rejects.toMatchObject({ code: 'IN_USE' })
  })

  it('カスタムサービスを削除する', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      presetId: null,
      name: '社内 Vault',
    })
    mocks.findFirstLocations.mockResolvedValue(undefined)

    await deleteCustomLocationService('org-1', 'svc-1', actor)

    expect(mocks.transaction).toHaveBeenCalledTimes(1)
    expect(mocks.deleteFn).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.LOCATION_CUSTOM_SERVICE_DELETE,
        before: { name: '社内 Vault' },
      }),
      expect.anything(),
    )
  })
})

describe('createCustomLocationType', () => {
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

    await expect(createCustomLocationType('org-1', 'svc-1', 'KV エントリ', actor))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('無効化されたサービスの場合 INACTIVE_SERVICE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      isActive: false,
    })

    await expect(createCustomLocationType('org-1', 'svc-1', 'KV エントリ', actor))
      .rejects.toMatchObject({ code: 'INACTIVE_SERVICE' })
  })

  it('同名のタイプが存在する場合 DUPLICATE エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      isActive: true,
    })
    mocks.findFirstTypes.mockResolvedValue({ id: 't-1', name: 'KV エントリ' })

    await expect(createCustomLocationType('org-1', 'svc-1', 'KV エントリ', actor))
      .rejects.toMatchObject({ code: 'DUPLICATE' })
  })

  it('カスタムタイプを作成する（key は null）', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      organizationId: 'org-1',
      isActive: true,
    })
    mocks.findFirstTypes.mockResolvedValue(undefined)

    const result = await createCustomLocationType('org-1', 'svc-1', 'KV エントリ', actor)

    expect(result).toEqual({ id: 'generated-id', name: 'KV エントリ' })
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ presetId: null, key: null, name: 'KV エントリ' }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.LOCATION_CUSTOM_TYPE_CREATE,
        after: { serviceId: 'svc-1', name: 'KV エントリ' },
      }),
      expect.anything(),
    )
  })
})

describe('deleteCustomLocationType', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.deleteWhere.mockResolvedValue(undefined)
    mocks.deleteFn.mockReturnValue({ where: mocks.deleteWhere })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = {
        query: {
          identityLocations: { findFirst: mocks.findFirstLocations },
        },
        delete: mocks.deleteFn,
      }
      return fn(tx)
    })
  })

  it('タイプが見つからない場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstTypes.mockResolvedValue(undefined)

    await expect(deleteCustomLocationType('org-1', 'svc-1', 't-1', actor))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('別組織のタイプの場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstTypes.mockResolvedValue({
      id: 't-1',
      presetId: null,
      name: 'KV エントリ',
      serviceId: 'svc-1',
      service: { organizationId: 'org-other' },
    })

    await expect(deleteCustomLocationType('org-1', 'svc-1', 't-1', actor))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('別サービス配下のタイプの場合 NOT_FOUND エラーを投げる', async () => {
    mocks.findFirstTypes.mockResolvedValue({
      id: 't-1',
      presetId: null,
      name: 'KV エントリ',
      serviceId: 'svc-other',
      service: { organizationId: 'org-1' },
    })

    await expect(deleteCustomLocationType('org-1', 'svc-1', 't-1', actor))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('プリセットタイプの場合 PRESET_IMMUTABLE エラーを投げる', async () => {
    mocks.findFirstTypes.mockResolvedValue({
      id: 't-1',
      presetId: 'tp-1',
      name: 'Repository Secret',
      serviceId: 'svc-1',
      service: { organizationId: 'org-1' },
    })

    await expect(deleteCustomLocationType('org-1', 'svc-1', 't-1', actor))
      .rejects.toMatchObject({ code: 'PRESET_IMMUTABLE' })
  })

  it('location で使用中の場合 IN_USE エラーを投げる', async () => {
    mocks.findFirstTypes.mockResolvedValue({
      id: 't-1',
      presetId: null,
      name: 'KV エントリ',
      serviceId: 'svc-1',
      service: { organizationId: 'org-1' },
    })
    mocks.findFirstLocations.mockResolvedValue({ id: 'loc-1' })

    await expect(deleteCustomLocationType('org-1', 'svc-1', 't-1', actor))
      .rejects.toMatchObject({ code: 'IN_USE' })
  })

  it('カスタムタイプを削除する', async () => {
    mocks.findFirstTypes.mockResolvedValue({
      id: 't-1',
      presetId: null,
      name: 'KV エントリ',
      serviceId: 'svc-1',
      service: { organizationId: 'org-1' },
    })
    mocks.findFirstLocations.mockResolvedValue(undefined)

    await deleteCustomLocationType('org-1', 'svc-1', 't-1', actor)

    expect(mocks.transaction).toHaveBeenCalledTimes(1)
    expect(mocks.deleteFn).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.LOCATION_CUSTOM_TYPE_DELETE,
        before: { name: 'KV エントリ', serviceId: 'svc-1' },
      }),
      expect.anything(),
    )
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

  it('組織内で解決できない場合 null を返す（JOIN + WHERE で SQL 側で絞り込む）', async () => {
    mocks.selectLimit.mockResolvedValue([])

    const result = await resolveLocationType('org-1', 'github_repo_secret')

    expect(result).toBeNull()
    expect(mocks.select).toHaveBeenCalledTimes(1)
  })

  it('組織のアクティブなサービス配下のタイプを解決する', async () => {
    mocks.selectLimit.mockResolvedValue([{ serviceId: 'svc-1', typeId: 't-1' }])

    const result = await resolveLocationType('org-1', 'github_repo_secret')

    expect(result).toEqual({ serviceId: 'svc-1', typeId: 't-1' })
  })
})

describe('validateLocationServiceTypeBelongsToOrg', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('サービスが見つからない場合 TENANT_MISMATCH エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue(undefined)

    await expect(validateLocationServiceTypeBelongsToOrg('org-1', 'svc-1', 't-1'))
      .rejects.toMatchObject({ code: 'TENANT_MISMATCH' })
  })

  it('タイプがサービスに属さない場合 TENANT_MISMATCH エラーを投げる', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      types: [{ id: 't-other' }],
    })

    await expect(validateLocationServiceTypeBelongsToOrg('org-1', 'svc-1', 't-1'))
      .rejects.toMatchObject({ code: 'TENANT_MISMATCH' })
  })

  it('サービスとタイプが正しく紐づく場合はエラーを投げない', async () => {
    mocks.findFirstServices.mockResolvedValue({
      id: 'svc-1',
      types: [{ id: 't-1' }],
    })

    await expect(validateLocationServiceTypeBelongsToOrg('org-1', 'svc-1', 't-1'))
      .resolves.toBeUndefined()
  })
})

describe('autoActivateLocationForIntegration', () => {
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

    const result = await autoActivateLocationForIntegration('org-1', 'unknown', actor)

    expect(result).toBeNull()
  })

  it('既に有効化済みの場合 null を返す', async () => {
    mocks.findFirstPresets.mockResolvedValue({ id: 'p-1', integrationType: 'github', typePresets: [] })
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', isActive: true, presetId: 'p-1' })

    const result = await autoActivateLocationForIntegration('org-1', 'github', actor)

    expect(result).toBeNull()
    expect(mocks.insert).not.toHaveBeenCalled()
  })

  it('既に有効化済みでも、プリセットに後から追加されたタイプを補充する', async () => {
    mocks.findFirstPresets.mockResolvedValue({
      id: 'p-1',
      integrationType: 'github',
      typePresets: [
        { id: 'tp-1', name: 'Repository Secret', key: 'github_repo_secret' },
        { id: 'tp-new', name: 'Codespaces Secret', key: 'github_codespaces_secret' },
      ],
    })
    mocks.findFirstServices.mockResolvedValue({ id: 'svc-1', isActive: true, presetId: 'p-1' })
    // 既存タイプは tp-1 のみ → tp-new が不足
    mocks.findManyTypes.mockResolvedValue([{ id: 't-1', presetId: 'tp-1' }])
    const onConflictMock = vi.fn().mockResolvedValue(undefined)
    mocks.insertValues.mockReturnValue({ onConflictDoNothing: onConflictMock })

    const result = await autoActivateLocationForIntegration('org-1', 'github', actor)

    expect(result).toBeNull()
    expect(mocks.insert).toHaveBeenCalledTimes(1)
    expect(mocks.insertValues).toHaveBeenCalledWith([
      expect.objectContaining({ presetId: 'tp-new', name: 'Codespaces Secret', key: 'github_codespaces_secret' }),
    ])
    expect(onConflictMock).toHaveBeenCalled()
  })

  it('無効化済みのプリセットを再有効化する', async () => {
    // autoActivateLocationForIntegration 内の presets findFirst
    mocks.findFirstPresets.mockResolvedValueOnce({ id: 'p-1', name: 'GitHub', integrationType: 'github', typePresets: [] })
    // autoActivateLocationForIntegration 内の services チェック（inactive）
    mocks.findFirstServices.mockResolvedValueOnce({ id: 'svc-1', isActive: false, presetId: 'p-1' })
    // activateLocationPreset 内の presets findFirst
    mocks.findFirstPresets.mockResolvedValueOnce({ id: 'p-1', name: 'GitHub', typePresets: [] })
    // activateLocationPreset 内の services チェック（inactive → 再有効化）
    mocks.findFirstServices.mockResolvedValueOnce({ id: 'svc-1', isActive: false, presetId: 'p-1' })
    mocks.transaction.mockImplementation(async (fn: Function) => {
      const tx = { update: mocks.update }
      return fn(tx)
    })

    const result = await autoActivateLocationForIntegration('org-1', 'github', actor)

    expect(result).toEqual({ serviceId: 'svc-1' })
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.LOCATION_SERVICE_PRESET_ACTIVATE,
        after: expect.objectContaining({ reactivated: true }),
      }),
      expect.anything(),
    )
  })

  it('未有効化のプリセットを自動有効化する', async () => {
    mocks.findFirstPresets.mockResolvedValueOnce({ id: 'p-1', integrationType: 'github', typePresets: [] })
    mocks.findFirstServices.mockResolvedValueOnce(undefined)
    mocks.findFirstPresets.mockResolvedValueOnce({
      id: 'p-1',
      name: 'GitHub',
      typePresets: [{ id: 'tp-1', name: 'Repository Secret', key: 'github_repo_secret' }],
    })
    mocks.findFirstServices.mockResolvedValueOnce(undefined)

    const result = await autoActivateLocationForIntegration('org-1', 'github', actor)

    expect(result).toEqual({ serviceId: 'generated-id' })
  })
})
