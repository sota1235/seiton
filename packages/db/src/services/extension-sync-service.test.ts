import { describe, it, expect, vi, beforeEach } from 'vitest'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../audit-log-constants'

const mocks = vi.hoisted(() => ({
  findFirstServices: vi.fn(),
  findManySyncRecords: vi.fn(),
  findManyCredentials: vi.fn(),
  transaction: vi.fn(),
  createAuditLog: vi.fn().mockResolvedValue(undefined),
  createId: vi.fn(),
  insertCredentialAdminsInTx: vi.fn(),
}))

vi.mock('../index', () => ({
  db: {
    query: {
      services: { findFirst: mocks.findFirstServices },
      credentialSyncRecords: { findMany: mocks.findManySyncRecords },
      identityCredentials: { findMany: mocks.findManyCredentials },
    },
    transaction: mocks.transaction,
  },
}))
vi.mock('drizzle-orm', () => ({
  and: (...conditions: unknown[]) => ({ op: 'and', conditions }),
  eq: (column: unknown, value: unknown) => ({ op: 'eq', column, value }),
  inArray: (column: unknown, values: unknown) => ({ op: 'inArray', column, values }),
}))
vi.mock('../schema/identity-credentials', () => ({
  identityCredentials: {
    id: 'identity_credentials.id',
    organizationId: 'identity_credentials.organization_id',
    serviceId: 'identity_credentials.service_id',
    identifierHint: 'identity_credentials.identifier_hint',
    name: 'identity_credentials.name',
  },
}))
vi.mock('../schema/credential-sync-records', () => ({
  credentialSyncRecords: {
    id: 'credential_sync_records.id',
    organizationId: 'credential_sync_records.organization_id',
    serviceId: 'credential_sync_records.service_id',
    source: 'credential_sync_records.source',
    credentialId: 'credential_sync_records.credential_id',
  },
}))
vi.mock('../schema/services', () => ({
  services: {
    organizationId: 'services.organization_id',
    name: 'services.name',
    isActive: 'services.is_active',
  },
}))
vi.mock('./credential-service', () => ({ insertCredentialAdminsInTx: mocks.insertCredentialAdminsInTx }))
vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))
vi.mock('@paralleldrive/cuid2', () => ({ createId: mocks.createId }))

import { previewCredentialSync, applyCredentialSync } from './extension-sync-service'

const SERVICE = {
  id: 'svc-1',
  name: 'Notion',
  keyTypes: [
    { id: 'kt-1', name: 'Internal Integration Secret' },
    { id: 'kt-2', name: 'OAuth Access Token' },
  ],
}

function candidate(overrides: Partial<{
  externalId: string
  displayName: string
  keyTypeName: string
  identifierHint: string | null
  configUrl: string | null
  capabilities: string[]
  lastUsedOn: string
}> = {}) {
  return {
    externalId: 'ext-1',
    displayName: 'My Integration',
    keyTypeName: 'Internal Integration Secret',
    identifierHint: 'abcd',
    configUrl: 'https://www.notion.so/my-integrations/internal/ext-1',
    ...overrides,
  }
}

const BASE_PARAMS = {
  organizationId: 'org-1',
  servicePresetName: 'Notion',
  source: 'notion',
}

// tx モック: insert().values() / update().set().where() のチェーンを記録する
function makeTx() {
  const insertValues = vi.fn().mockResolvedValue(undefined)
  const updateWhere = vi.fn().mockResolvedValue(undefined)
  const updateSet = vi.fn().mockReturnValue({ where: updateWhere })
  const tx = {
    insert: vi.fn().mockReturnValue({ values: insertValues }),
    update: vi.fn().mockReturnValue({ set: updateSet }),
  }
  return { tx, insertValues, updateSet, updateWhere }
}

type Condition = { op: string; column?: unknown; value?: unknown; conditions?: Condition[] }

// and() でネストされた条件木を平坦化して個々の比較条件を取り出す
function flattenConditions(condition: Condition | undefined): Condition[] {
  if (!condition) return []
  if (condition.op === 'and') return (condition.conditions ?? []).flatMap(flattenConditions)
  return [condition]
}

function expectOrgScoped(condition: Condition | undefined, column: string, organizationId: string) {
  expect(flattenConditions(condition)).toContainEqual({
    op: 'eq',
    column,
    value: organizationId,
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.findFirstServices.mockResolvedValue(SERVICE)
  mocks.findManySyncRecords.mockResolvedValue([])
  mocks.findManyCredentials.mockResolvedValue([])
  let seq = 0
  mocks.createId.mockImplementation(() => `generated-${++seq}`)
})

describe('previewCredentialSync', () => {
  it('サービスが未有効化の場合 SERVICE_NOT_ACTIVATED を投げる', async () => {
    mocks.findFirstServices.mockResolvedValue(undefined)

    await expect(
      previewCredentialSync({ ...BASE_PARAMS, candidates: [candidate()] }),
    ).rejects.toMatchObject({ code: 'SERVICE_NOT_ACTIVATED' })
  })

  it('未知の keyType の場合 KEY_TYPE_NOT_FOUND を投げる', async () => {
    await expect(
      previewCredentialSync({
        ...BASE_PARAMS,
        candidates: [candidate({ keyTypeName: 'Unknown Key Type' })],
      }),
    ).rejects.toMatchObject({ code: 'KEY_TYPE_NOT_FOUND' })
  })

  it('シークレット形状の identifierHint を HINT_REJECTED で拒否する', async () => {
    for (const hint of ['secret_abcdefghijklmnop', 'ntn_1234', 'abc-defg', 'a'.repeat(9)]) {
      await expect(
        previewCredentialSync({ ...BASE_PARAMS, candidates: [candidate({ identifierHint: hint })] }),
      ).rejects.toMatchObject({ code: 'HINT_REJECTED' })
    }
  })

  it('候補数が上限を超える場合 BATCH_TOO_LARGE を投げる', async () => {
    const candidates = Array.from({ length: 201 }, (_, i) =>
      candidate({ externalId: `ext-${i}` }),
    )
    await expect(
      previewCredentialSync({ ...BASE_PARAMS, candidates }),
    ).rejects.toMatchObject({ code: 'BATCH_TOO_LARGE' })
  })

  it('sync record がない候補は create になる', async () => {
    const result = await previewCredentialSync({ ...BASE_PARAMS, candidates: [candidate()] })

    expect(result.items).toEqual([
      { externalId: 'ext-1', disposition: 'create', existingCredentialId: null, changedFields: [] },
    ])
    expect(result.disappeared).toEqual([])
  })

  it('sync record があり機械管理フィールドが変わった候補は update になる', async () => {
    mocks.findManySyncRecords.mockResolvedValue([
      { id: 'rec-1', externalId: 'ext-1', credentialId: 'cred-1', displayName: 'My Integration', disappearedAt: null },
    ])
    mocks.findManyCredentials.mockResolvedValue([
      { id: 'cred-1', identifierHint: 'zzzz', configUrl: candidate().configUrl },
    ])

    const result = await previewCredentialSync({ ...BASE_PARAMS, candidates: [candidate()] })

    expect(result.items[0]).toEqual({
      externalId: 'ext-1',
      disposition: 'update',
      existingCredentialId: 'cred-1',
      changedFields: ['identifierHint'],
    })
  })

  it('差分がない候補は unchanged になる', async () => {
    mocks.findManySyncRecords.mockResolvedValue([
      { id: 'rec-1', externalId: 'ext-1', credentialId: 'cred-1', displayName: 'My Integration', disappearedAt: null },
    ])
    mocks.findManyCredentials.mockResolvedValue([
      { id: 'cred-1', identifierHint: 'abcd', configUrl: candidate().configUrl },
    ])

    const result = await previewCredentialSync({ ...BASE_PARAMS, candidates: [candidate()] })

    expect(result.items[0]!.disposition).toBe('unchanged')
  })

  it('同一 keyType + hint の手動登録済み credential がある場合 possible_duplicate を警告する', async () => {
    mocks.findManyCredentials.mockResolvedValue([
      { id: 'cred-manual', keyTypeId: 'kt-1', identifierHint: 'abcd' },
    ])

    const result = await previewCredentialSync({ ...BASE_PARAMS, candidates: [candidate()] })

    expect(result.items[0]).toEqual({
      externalId: 'ext-1',
      disposition: 'possible_duplicate',
      existingCredentialId: 'cred-manual',
      changedFields: [],
    })
  })

  it('linked credential の読み取りを organization_id で絞る', async () => {
    mocks.findManySyncRecords.mockResolvedValue([
      { id: 'rec-1', externalId: 'ext-1', credentialId: 'cred-1', displayName: 'My Integration', disappearedAt: null },
    ])
    mocks.findManyCredentials.mockResolvedValue([
      { id: 'cred-1', identifierHint: 'abcd', configUrl: candidate().configUrl },
    ])

    await previewCredentialSync({ ...BASE_PARAMS, candidates: [candidate()] })

    const where = mocks.findManyCredentials.mock.calls[0]![0].where as Condition
    expectOrgScoped(where, 'identity_credentials.organization_id', 'org-1')
    expect(flattenConditions(where)).toContainEqual({
      op: 'inArray',
      column: 'identity_credentials.id',
      values: ['cred-1'],
    })
  })

  it('今回のスキャンに含まれない既知レコードを disappeared として返す', async () => {
    mocks.findManySyncRecords.mockResolvedValue([
      { id: 'rec-gone', externalId: 'ext-gone', credentialId: 'cred-gone', displayName: 'Old Key', disappearedAt: null },
    ])
    mocks.findManyCredentials.mockResolvedValue([
      { id: 'cred-gone', identifierHint: 'gone', configUrl: null },
    ])

    const result = await previewCredentialSync({ ...BASE_PARAMS, candidates: [candidate()] })

    expect(result.disappeared).toEqual([
      { externalId: 'ext-gone', credentialId: 'cred-gone', displayName: 'Old Key' },
    ])
  })
})

describe('applyCredentialSync', () => {
  const APPLY_PARAMS = {
    ...BASE_PARAMS,
    actor: { actorType: 'user' as const, actorId: 'user-1' },
    adapterVersion: 1,
  }

  it('承認された新規候補は credential + sync record を作成し audit log を記録する', async () => {
    const { tx, insertValues } = makeTx()
    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => fn(tx))

    const result = await applyCredentialSync({
      ...APPLY_PARAMS,
      candidates: [candidate()],
      approvedExternalIds: ['ext-1'],
    })

    expect(result).toEqual({ created: 1, updated: 0, unchanged: 0, disappeared: 0 })
    expect(tx.insert).toHaveBeenCalledTimes(2)
    expect(mocks.insertCredentialAdminsInTx).toHaveBeenCalledWith(tx, expect.objectContaining({ adminUserIds: ['user-1'] }))
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        serviceId: 'svc-1',
        keyTypeId: 'kt-1',
        name: 'My Integration',
        purpose: 'My Integration',
        identifierHint: 'abcd',
        enrichmentSource: 'extension',
        enrichedBy: 'user-1',
      }),
    )
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'notion',
        externalId: 'ext-1',
        displayName: 'My Integration',
        adapterVersion: 1,
      }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.EXTENSION_SYNC_CREATE,
        resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
        actor: { actorType: 'user', actorId: 'user-1' },
      }),
      tx,
    )
  })

  it('承認されなかった候補は書き込まない', async () => {
    const { tx } = makeTx()
    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => fn(tx))

    const result = await applyCredentialSync({
      ...APPLY_PARAMS,
      candidates: [candidate()],
      approvedExternalIds: [],
    })

    expect(result).toEqual({ created: 0, updated: 0, unchanged: 0, disappeared: 0 })
    expect(tx.insert).not.toHaveBeenCalled()
  })

  it('既存レコードは機械管理フィールドのみ更新し name / purpose を上書きしない', async () => {
    mocks.findManySyncRecords.mockResolvedValue([
      { id: 'rec-1', externalId: 'ext-1', credentialId: 'cred-1', displayName: 'My Integration', disappearedAt: null },
    ])
    mocks.findManyCredentials.mockResolvedValue([
      { id: 'cred-1', identifierHint: 'zzzz', configUrl: candidate().configUrl },
    ])
    const { tx, updateSet } = makeTx()
    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => fn(tx))

    const result = await applyCredentialSync({
      ...APPLY_PARAMS,
      candidates: [candidate()],
      approvedExternalIds: ['ext-1'],
    })

    expect(result).toEqual({ created: 0, updated: 1, unchanged: 0, disappeared: 0 })
    // credential 側の update に purpose が含まれないこと
    const credentialUpdate = updateSet.mock.calls.find((call) => 'identifierHint' in (call[0] as object))
    expect(credentialUpdate![0]).not.toHaveProperty('name')
    expect(credentialUpdate![0]).not.toHaveProperty('purpose')
    expect(credentialUpdate![0]).toMatchObject({ identifierHint: 'abcd' })
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: AUDIT_ACTIONS.EXTENSION_SYNC_UPDATE }),
      tx,
    )
  })

  it('linked credential の読み取りと identityCredentials の UPDATE を organization_id で絞る', async () => {
    mocks.findManySyncRecords.mockResolvedValue([
      { id: 'rec-1', externalId: 'ext-1', credentialId: 'cred-1', displayName: 'My Integration', disappearedAt: null },
    ])
    mocks.findManyCredentials.mockResolvedValue([
      { id: 'cred-1', identifierHint: 'zzzz', configUrl: candidate().configUrl },
    ])
    const { tx, updateWhere } = makeTx()
    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => fn(tx))

    await applyCredentialSync({
      ...APPLY_PARAMS,
      candidates: [candidate()],
      approvedExternalIds: ['ext-1'],
    })

    const readWhere = mocks.findManyCredentials.mock.calls[0]![0].where as Condition
    expectOrgScoped(readWhere, 'identity_credentials.organization_id', 'org-1')

    const credentialUpdateWhere = updateWhere.mock.calls
      .map((call) => flattenConditions(call[0] as Condition))
      .find((conditions) =>
        conditions.some((c) => c.op === 'eq' && c.column === 'identity_credentials.id'),
      )
    expect(credentialUpdateWhere).toBeDefined()
    expect(credentialUpdateWhere).toContainEqual({
      op: 'eq',
      column: 'identity_credentials.id',
      value: 'cred-1',
    })
    expect(credentialUpdateWhere).toContainEqual({
      op: 'eq',
      column: 'identity_credentials.organization_id',
      value: 'org-1',
    })
  })

  it('差分がない既存レコードは lastSeenAt のみ更新し audit log を記録しない', async () => {
    mocks.findManySyncRecords.mockResolvedValue([
      { id: 'rec-1', externalId: 'ext-1', credentialId: 'cred-1', displayName: 'My Integration', disappearedAt: null },
    ])
    mocks.findManyCredentials.mockResolvedValue([
      { id: 'cred-1', identifierHint: 'abcd', configUrl: candidate().configUrl },
    ])
    const { tx } = makeTx()
    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => fn(tx))

    const result = await applyCredentialSync({
      ...APPLY_PARAMS,
      candidates: [candidate()],
      approvedExternalIds: ['ext-1'],
    })

    expect(result).toEqual({ created: 0, updated: 0, unchanged: 1, disappeared: 0 })
    expect(tx.update).toHaveBeenCalledTimes(1)
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })

  it('スキャンに含まれない既知レコードに disappearedAt を記録する（自動 revoke しない）', async () => {
    mocks.findManySyncRecords.mockResolvedValue([
      { id: 'rec-gone', externalId: 'ext-gone', credentialId: 'cred-gone', displayName: 'Old Key', disappearedAt: null },
    ])
    mocks.findManyCredentials.mockResolvedValue([
      { id: 'cred-gone', identifierHint: 'gone', configUrl: null },
    ])
    const { tx, updateSet } = makeTx()
    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => fn(tx))

    const result = await applyCredentialSync({
      ...APPLY_PARAMS,
      candidates: [candidate()],
      approvedExternalIds: ['ext-1'],
    })

    expect(result.disappeared).toBe(1)
    expect(updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ disappearedAt: expect.any(Date) }),
    )
    // credential 自体の status は変更しない
    const statusUpdate = updateSet.mock.calls.find((call) => 'status' in (call[0] as object))
    expect(statusUpdate).toBeUndefined()
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.EXTENSION_SYNC_DISAPPEARED,
        resourceType: RESOURCE_TYPES.CREDENTIAL_SYNC_RECORD,
        resourceId: 'rec-gone',
      }),
      tx,
    )
  })

  it('既に disappearedAt が付いたレコードには再記録しない（冪等性）', async () => {
    mocks.findManySyncRecords.mockResolvedValue([
      { id: 'rec-gone', externalId: 'ext-gone', credentialId: 'cred-gone', displayName: 'Old Key', disappearedAt: new Date('2026-01-01') },
    ])
    mocks.findManyCredentials.mockResolvedValue([
      { id: 'cred-gone', identifierHint: 'gone', configUrl: null },
    ])
    const { tx } = makeTx()
    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => fn(tx))

    const result = await applyCredentialSync({
      ...APPLY_PARAMS,
      candidates: [],
      approvedExternalIds: [],
    })

    expect(result.disappeared).toBe(0)
    expect(tx.update).not.toHaveBeenCalled()
  })

  it('ユニークインデックス違反を DUPLICATE として投げる', async () => {
    const uniqueError = Object.assign(new Error('duplicate key'), { code: '23505' })
    mocks.transaction.mockRejectedValue(uniqueError)

    await expect(
      applyCredentialSync({
        ...APPLY_PARAMS,
        candidates: [candidate()],
        approvedExternalIds: ['ext-1'],
      }),
    ).rejects.toMatchObject({ code: 'DUPLICATE' })
  })

  it('トランザクション内のエラーはそのまま伝播する（部分書き込みを防ぐ）', async () => {
    const dbError = new Error('connection lost')
    mocks.transaction.mockRejectedValue(dbError)

    await expect(
      applyCredentialSync({
        ...APPLY_PARAMS,
        candidates: [candidate()],
        approvedExternalIds: ['ext-1'],
      }),
    ).rejects.toThrow('connection lost')
  })

  it('シークレット形状の hint は書き込み前に HINT_REJECTED で拒否する', async () => {
    await expect(
      applyCredentialSync({
        ...APPLY_PARAMS,
        candidates: [candidate({ identifierHint: 'secret_abcdefghijklmnopqrstu' })],
        approvedExternalIds: ['ext-1'],
      }),
    ).rejects.toMatchObject({ code: 'HINT_REJECTED' })
    expect(mocks.transaction).not.toHaveBeenCalled()
  })
})

describe('権限と最終使用日の同期', () => {
  const PERMISSIONS = { source: 'scanner', summary: 'Notion API', details: { capabilities: ['Notion API'] } }
  const synced = candidate({ capabilities: ['Notion API'], lastUsedOn: '2026-12-20' })

  function mockExisting(fields: { permissions: unknown; lastUsedAt: Date | null }) {
    mocks.findManySyncRecords.mockResolvedValue([
      { id: 'rec-1', externalId: 'ext-1', credentialId: 'cred-1', displayName: 'My Integration', disappearedAt: null },
    ])
    mocks.findManyCredentials.mockResolvedValue([
      { id: 'cred-1', identifierHint: 'abcd', configUrl: candidate().configUrl, ...fields },
    ])
  }

  async function apply() {
    const { tx, insertValues, updateSet } = makeTx()
    mocks.transaction.mockImplementation(async (fn: (tx: unknown) => Promise<void>) => fn(tx))
    await applyCredentialSync({
      ...BASE_PARAMS,
      actor: { actorType: 'user', actorId: 'user-1' },
      adapterVersion: 1,
      candidates: [synced],
      approvedExternalIds: ['ext-1'],
    })
    return { insertValues, updateSet }
  }

  async function changedFields() {
    return (await previewCredentialSync({ ...BASE_PARAMS, candidates: [synced] })).items[0]!.changedFields
  }

  it('新規作成時に保存する', async () => {
    const { insertValues } = await apply()

    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ permissions: PERMISSIONS, lastUsedAt: new Date('2026-12-20T00:00:00Z') }),
    )
  })

  it('同期済みの Credential に後から補う', async () => {
    mockExisting({ permissions: null, lastUsedAt: null })

    expect(await changedFields()).toEqual(['permissions', 'lastUsedAt'])
    const { updateSet } = await apply()
    expect(updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ permissions: PERMISSIONS, lastUsedAt: new Date('2026-12-20T00:00:00Z') }),
    )
  })

  it('同じ内容なら差分にしない', async () => {
    mockExisting({ permissions: PERMISSIONS, lastUsedAt: new Date('2026-12-20T00:00:00Z') })

    expect(await changedFields()).toEqual([])
  })

  it('人が書いた権限を上書きせず、最終使用日を巻き戻さない', async () => {
    mockExisting({ permissions: { source: 'manual', freeText: '読み取りのみ' }, lastUsedAt: new Date('2026-12-25T00:00:00Z') })

    expect(await changedFields()).toEqual([])
  })

  it('権限にシークレットらしい文字列があれば HINT_REJECTED で拒否する', async () => {
    await expect(
      previewCredentialSync({ ...BASE_PARAMS, candidates: [candidate({ capabilities: ['ntn_abcdefghijklmnopqrstuvwxyz'] })] }),
    ).rejects.toMatchObject({ code: 'HINT_REJECTED' })
  })
})
