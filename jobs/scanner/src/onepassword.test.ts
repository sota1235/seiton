import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => {
  const applyOwnerLabels = vi.fn()
  // onepassword-fetch モック
  const createClientMock = vi.fn()
  const fetchVaultsMock = vi.fn()
  const fetchVaultItemsMock = vi.fn()

  // テーブルのセンチネル（insert / update の呼び分けをテーブル参照で検証する）
  const identityLocationsTable = { marker: 'identityLocations' }
  const onepasswordSyncTargetsTable = { marker: 'onepasswordSyncTargets' }

  // tx 内の書き込みを記録する
  const insertedRows: { table: unknown; values: Record<string, unknown> | Record<string, unknown>[] }[] = []
  const updatedRows: { table: unknown; set: Record<string, unknown> }[] = []
  const softDeleteReturningMock = vi.fn().mockResolvedValue([])

  const txInsertMock = vi.fn((table: unknown) => ({
    values: async (values: Record<string, unknown>) => {
      insertedRows.push({ table, values })
    },
  }))
  const txUpdateMock = vi.fn((table: unknown) => ({
    set: (set: Record<string, unknown>) => {
      updatedRows.push({ table, set })
      const result = Promise.resolve(undefined) as Promise<undefined> & {
        returning: typeof softDeleteReturningMock
      }
      return {
        where: () => {
          const promise = Promise.resolve(undefined) as typeof result
          promise.returning = softDeleteReturningMock
          return promise
        },
      }
    },
  }))

  const txSyncTargetsFindManyMock = vi.fn()
  const txLocationsFindManyMock = vi.fn()

  const integrationsFindFirstMock = vi.fn()
  const transactionMock = vi.fn()

  const readOnePasswordCredentialMock = vi.fn()
  const autoActivateForIntegrationMock = vi.fn().mockResolvedValue(null)
  const resolveLocationTypeMock = vi.fn()

  return {
    applyOwnerLabels,
    createClientMock,
    fetchVaultsMock,
    fetchVaultItemsMock,
    identityLocationsTable,
    onepasswordSyncTargetsTable,
    insertedRows,
    updatedRows,
    softDeleteReturningMock,
    txInsertMock,
    txUpdateMock,
    txSyncTargetsFindManyMock,
    txLocationsFindManyMock,
    integrationsFindFirstMock,
    transactionMock,
    readOnePasswordCredentialMock,
    autoActivateForIntegrationMock,
    resolveLocationTypeMock,
  }
})

vi.mock('./onepassword-fetch', () => ({
  createOnePasswordClient: mocks.createClientMock,
  fetchOnePasswordVaults: mocks.fetchVaultsMock,
  fetchOnePasswordVaultItems: mocks.fetchVaultItemsMock,
}))

vi.mock('@seiton/credentials-db/reader', () => ({
  readOnePasswordCredential: mocks.readOnePasswordCredentialMock,
}))

// 実 DB で確かめる（location-owners.integration.test.ts）
vi.mock('./location-owners', () => ({
  applyOwnerLabels: mocks.applyOwnerLabels,
  loadOwnerDirectory: vi.fn(),
}))

vi.mock('@seiton/db', () => {
  const mockTx = {
    query: {
      onepasswordSyncTargets: { findMany: mocks.txSyncTargetsFindManyMock },
      identityLocations: { findMany: mocks.txLocationsFindManyMock },
    },
    insert: mocks.txInsertMock,
    update: mocks.txUpdateMock,
  }
  mocks.transactionMock.mockImplementation(
    async (cb: (tx: typeof mockTx) => Promise<unknown>) => cb(mockTx),
  )

  return {
    LOCATION_TYPE_KEYS: {
      ONEPASSWORD_VAULT_ITEM: 'onepassword_vault_item',
    },
    ONEPASSWORD_SYNC_TARGET_MAX_ROWS: 2000,
    db: {
      query: { integrations: { findFirst: mocks.integrationsFindFirstMock } },
      transaction: mocks.transactionMock,
    },
    integrations: {},
    identityLocations: mocks.identityLocationsTable,
    onepasswordSyncTargets: mocks.onepasswordSyncTargetsTable,
    autoActivateForIntegration: mocks.autoActivateForIntegrationMock,
    resolveLocationType: mocks.resolveLocationTypeMock,
  }
})

import { discoverOnePasswordItems, scanOnePasswordIntegration } from './onepassword'
import type { ScanLogCollector } from './scan-log-collector'

function stubCollector(): ScanLogCollector {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    hasWarnings: () => false,
    drain: () => [],
  }
}
let collector: ScanLogCollector

const VAULT = { vaultId: 'vault-1', vaultName: 'Infra' }

function opItem(overrides: Record<string, unknown> = {}) {
  return {
    vaultId: 'vault-1',
    itemId: 'item-1',
    title: 'Stripe API Key',
    category: 'API_CREDENTIAL',
    tags: ['seiton'],
    websites: [],
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-02T00:00:00.000Z',
    ...overrides,
  }
}

function syncTarget(overrides: Record<string, unknown> = {}) {
  return {
    id: 'target-1',
    organizationId: 'org-1',
    integrationId: 'int-1',
    vaultId: 'vault-1',
    vaultName: 'Infra',
    itemId: 'item-1',
    itemTitle: 'Stripe API Key',
    status: 'pending',
    lastSeenAt: null,
    lastTaggedAt: null,
    missingSince: null,
    ...overrides,
  }
}

// insert は複数行を 1 回の values(rows) で発行するため、行単位にフラット化して検証する
function insertedRowsFor(table: unknown): Record<string, unknown>[] {
  return mocks.insertedRows
    .filter((r) => r.table === table)
    .flatMap((r) => (Array.isArray(r.values) ? r.values : [r.values]))
}
function locationInserts() {
  return insertedRowsFor(mocks.identityLocationsTable)
}
function syncTargetInserts() {
  return insertedRowsFor(mocks.onepasswordSyncTargetsTable)
}
function syncTargetUpdates() {
  return mocks.updatedRows.filter((r) => r.table === mocks.onepasswordSyncTargetsTable)
}
function locationUpdates() {
  return mocks.updatedRows.filter((r) => r.table === mocks.identityLocationsTable)
}

function setupHappyPath() {
  mocks.integrationsFindFirstMock.mockResolvedValue({
    id: 'int-1',
    organizationId: 'org-1',
    type: 'onepassword',
    displayName: '1Password',
    config: { onepasswordSyncTag: 'seiton', onepasswordAccountUrl: 'https://my.1password.com' },
  })
  mocks.readOnePasswordCredentialMock.mockResolvedValue({
    type: 'onepassword',
    serviceAccountToken: `ops_${'A'.repeat(40)}`,
  })
  mocks.createClientMock.mockResolvedValue({})
  mocks.resolveLocationTypeMock.mockResolvedValue({ serviceId: 'svc-1', typeId: 'type-1' })
  mocks.fetchVaultsMock.mockResolvedValue([VAULT])
  mocks.fetchVaultItemsMock.mockResolvedValue([opItem()])
  mocks.txSyncTargetsFindManyMock.mockResolvedValue([])
  mocks.txLocationsFindManyMock.mockResolvedValue([])
  mocks.softDeleteReturningMock.mockResolvedValue([])
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.insertedRows.length = 0
  mocks.updatedRows.length = 0
  collector = stubCollector()
  setupHappyPath()
})

describe('discoverOnePasswordItems', () => {
  it('Vault ごとのアイテムを収集し、失敗した Vault を区別して返す', async () => {
    mocks.fetchVaultsMock.mockResolvedValue([
      VAULT,
      { vaultId: 'vault-2', vaultName: 'Broken' },
    ])
    mocks.fetchVaultItemsMock.mockImplementation(async (_client: unknown, vaultId: string) => {
      if (vaultId === 'vault-2') throw new Error('403')
      return [opItem()]
    })

    const result = await discoverOnePasswordItems({} as never)

    expect(result.items).toHaveLength(1)
    expect(result.listedVaultIds.has('vault-1')).toBe(true)
    expect(result.listedVaultIds.has('vault-2')).toBe(false)
    expect(result.failedVaultIds).toEqual(['vault-2'])
    expect(result.vaultNameById.get('vault-1')).toBe('Infra')
  })

  it('Vault 一覧の取得失敗は throw する（0 件と誤認しない）', async () => {
    mocks.fetchVaultsMock.mockRejectedValue(new Error('unauthorized'))
    await expect(discoverOnePasswordItems({} as never)).rejects.toThrow('unauthorized')
  })
})

describe('scanOnePasswordIntegration', () => {
  it('タグ付きアイテムを同期候補（pending）として登録し、Location は作らない', async () => {
    const result = await scanOnePasswordIntegration('int-1', 'org-1', collector)

    expect(result.found).toBe(1)
    expect(result.created).toBe(0)
    expect(result.credentialsCreated).toBe(0)
    expect(syncTargetInserts()).toHaveLength(1)
    expect(syncTargetInserts()[0]!).toMatchObject({
      status: 'pending',
      vaultId: 'vault-1',
      itemId: 'item-1',
      vaultName: 'Infra',
      itemTitle: 'Stripe API Key',
    })
    expect(locationInserts()).toHaveLength(0)
  })

  it('タグの照合は大文字小文字を区別しない', async () => {
    mocks.fetchVaultItemsMock.mockResolvedValue([opItem({ tags: ['Seiton'] })])
    const result = await scanOnePasswordIntegration('int-1', 'org-1', collector)
    expect(result.found).toBe(1)
    expect(syncTargetInserts()).toHaveLength(1)
  })

  it('approved のアイテムのみ Location を upsert する', async () => {
    mocks.txSyncTargetsFindManyMock.mockResolvedValue([
      syncTarget({ status: 'approved' }),
      syncTarget({ id: 'target-2', itemId: 'item-2', status: 'pending' }),
    ])
    mocks.fetchVaultItemsMock.mockResolvedValue([
      opItem(),
      opItem({ itemId: 'item-2', title: 'Notion Token' }),
    ])

    const result = await scanOnePasswordIntegration('int-1', 'org-1', collector)

    expect(result.created).toBe(1)
    expect(locationInserts()).toHaveLength(1)
    expect(locationInserts()[0]!).toMatchObject({
      name: 'Vault Item: Infra / Stripe API Key',
      identifier: 'onepassword_vault_item:vault-1:item-1',
      path: 'Infra/Stripe API Key',
      configUrl: 'https://my.1password.com/vaults/vault-1/allitems/item-1',
    })
    // rawMetadata にシークレット値に相当するフィールドが含まれないこと
    expect(Object.keys(locationInserts()[0]!['rawMetadata'] as object).sort()).toEqual(
      ['category', 'generatedName', 'itemCreatedAt', 'itemUpdatedAt', 'itemId', 'tags', 'vaultId', 'websites'].sort(),
    )
  })

  it('アカウント URL が未設定なら、トークンのサインインアドレスからリンクを作る', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValue({ id: 'int-1', type: 'onepassword', displayName: '1Password', config: {} })
    const payload = Buffer.from(JSON.stringify({ signInAddress: 'example.1password.com' })).toString('base64')
    mocks.readOnePasswordCredentialMock.mockResolvedValue({ type: 'onepassword', serviceAccountToken: `ops_${payload}` })
    mocks.txSyncTargetsFindManyMock.mockResolvedValue([syncTarget({ status: 'approved' })])

    await scanOnePasswordIntegration('int-1', 'org-1', collector)

    expect(locationInserts()[0]!['configUrl']).toBe('https://example.1password.com/vaults/vault-1/allitems/item-1')
  })

  it('承認済みのアイテムのタグを、キーと値に分けてオーナーの照合に渡す', async () => {
    mocks.integrationsFindFirstMock.mockResolvedValue({
      id: 'int-1',
      type: 'onepassword',
      displayName: '1Password',
      config: { teamLabelKey: 'team' },
    })
    mocks.txSyncTargetsFindManyMock.mockResolvedValue([syncTarget({ status: 'approved' })])
    mocks.fetchVaultItemsMock.mockResolvedValue([
      opItem({ tags: ['seiton', 'team/platform'] }),
      opItem({ itemId: 'item-2', tags: ['seiton', 'team/other'] }),
    ])

    await scanOnePasswordIntegration('int-1', 'org-1', collector)

    expect(mocks.applyOwnerLabels.mock.lastCall![2].labelsByIdentifier).toEqual(
      new Map([['onepassword_vault_item:vault-1:item-1', [{ key: 'team', value: 'platform' }]]]),
    )
  })

  it('既存の Location は 1 クエリのプリロードで照合し、insert ではなく更新する', async () => {
    mocks.txSyncTargetsFindManyMock.mockResolvedValue([syncTarget({ status: 'approved' })])
    mocks.txLocationsFindManyMock.mockResolvedValue([
      { id: 'loc-1', name: null, rawMetadata: null, identifier: 'onepassword_vault_item:vault-1:item-1' },
    ])

    const result = await scanOnePasswordIntegration('int-1', 'org-1', collector)

    expect(result.created).toBe(0)
    expect(result.updated).toBe(1)
    expect(locationInserts()).toHaveLength(0)
    expect(mocks.txLocationsFindManyMock).toHaveBeenCalledTimes(1)
    const update = locationUpdates().find((u) => 'lastSeenAt' in u.set)!
    expect(update.set['archivedAt']).toBeNull()
  })

  it('タグが外れた approved アイテムも Location は維持される（lastTaggedAt は更新しない）', async () => {
    const previouslyTagged = new Date('2026-08-01T00:00:00Z')
    mocks.txSyncTargetsFindManyMock.mockResolvedValue([
      syncTarget({ status: 'approved', lastTaggedAt: previouslyTagged }),
    ])
    mocks.fetchVaultItemsMock.mockResolvedValue([opItem({ tags: [] })])

    const result = await scanOnePasswordIntegration('int-1', 'org-1', collector)

    // Location は upsert され、soft-delete の対象にならない
    expect(result.created).toBe(1)
    // lastSeenAt のみ更新され、lastTaggedAt は保持される（タグ外れ警告は導出で判定）
    const update = syncTargetUpdates()[0]!
    expect(update.set['lastSeenAt']).toBeInstanceOf(Date)
    expect(update.set).not.toHaveProperty('lastTaggedAt')
    expect(update.set['missingSince']).toBeNull()
  })

  it('1Password 側で消えたアイテムは missing_since を立て、Location を soft-delete する', async () => {
    mocks.txSyncTargetsFindManyMock.mockResolvedValue([syncTarget({ status: 'approved' })])
    mocks.fetchVaultItemsMock.mockResolvedValue([])
    mocks.softDeleteReturningMock.mockResolvedValue([{ id: 'loc-1' }])

    const result = await scanOnePasswordIntegration('int-1', 'org-1', collector)

    expect(result.deleted).toBe(1)
    const update = syncTargetUpdates()[0]!
    expect(update.set['missingSince']).toBeInstanceOf(Date)
    expect(locationInserts()).toHaveLength(0)
  })

  it('dismissed のアイテムは Location を作らず、既存 Location は soft-delete に委ねる', async () => {
    mocks.txSyncTargetsFindManyMock.mockResolvedValue([syncTarget({ status: 'dismissed' })])

    await scanOnePasswordIntegration('int-1', 'org-1', collector)

    expect(locationInserts()).toHaveLength(0)
    expect(locationUpdates().filter((u) => !('archivedAt' in u.set))).toHaveLength(0)
  })

  it('Vault 単位の取得失敗では missing_since を立てない（見えなかっただけ）', async () => {
    mocks.fetchVaultsMock.mockResolvedValue([
      VAULT,
      { vaultId: 'vault-2', vaultName: 'Broken' },
    ])
    mocks.fetchVaultItemsMock.mockImplementation(async (_client: unknown, vaultId: string) => {
      if (vaultId === 'vault-2') throw new Error('403')
      return []
    })
    mocks.txSyncTargetsFindManyMock.mockResolvedValue([
      syncTarget({ status: 'approved', vaultId: 'vault-2' }),
    ])

    await scanOnePasswordIntegration('int-1', 'org-1', collector)

    // 失敗した Vault の行は一切更新しない（missing_since も検出時刻も）
    expect(syncTargetUpdates()).toHaveLength(0)
  })

  it('全 Vault でアイテム取得に失敗した場合はスキャンを失敗させる', async () => {
    mocks.fetchVaultItemsMock.mockRejectedValue(new Error('403'))
    await expect(scanOnePasswordIntegration('int-1', 'org-1', collector)).rejects.toThrow(
      '全 Vault',
    )
    expect(mocks.transactionMock).not.toHaveBeenCalled()
  })

  it('行数上限に達している場合は新規候補を登録せず、既存行の処理は継続する', async () => {
    const existing = Array.from({ length: 2000 }, (_, i) =>
      syncTarget({ id: `t-${i}`, itemId: `existing-${i}` }),
    )
    mocks.txSyncTargetsFindManyMock.mockResolvedValue(existing)
    mocks.fetchVaultItemsMock.mockResolvedValue([opItem({ itemId: 'new-item' })])

    await scanOnePasswordIntegration('int-1', 'org-1', collector)

    expect(syncTargetInserts()).toHaveLength(0)
  })

  it('同期対象もタグ付きアイテムも無ければ found=0 で正常終了する', async () => {
    mocks.fetchVaultItemsMock.mockResolvedValue([opItem({ tags: ['other'] })])
    const result = await scanOnePasswordIntegration('int-1', 'org-1', collector)
    expect(result).toEqual({
      found: 0,
      created: 0,
      updated: 0,
      deleted: 0,
      credentialsCreated: 0,
      summary: [{ resource: 'onepassword_vault_items', found: 0, created: 0, updated: 0, deleted: 0 }],
    })
  })

  it('credential 未設定なら throw する', async () => {
    mocks.readOnePasswordCredentialMock.mockResolvedValue(null)
    await expect(scanOnePasswordIntegration('int-1', 'org-1', collector)).rejects.toThrow(
      'credential is not configured',
    )
  })

  it('クライアント初期化の失敗（トークン失効等）は throw する', async () => {
    mocks.createClientMock.mockRejectedValue(new Error('invalid token'))
    await expect(scanOnePasswordIntegration('int-1', 'org-1', collector)).rejects.toThrow('invalid token')
  })

  it('Location タイプが解決できなくても seen に積み、soft-delete で誤削除しない', async () => {
    mocks.resolveLocationTypeMock.mockResolvedValue(null)
    mocks.txSyncTargetsFindManyMock.mockResolvedValue([syncTarget({ status: 'approved' })])

    const result = await scanOnePasswordIntegration('int-1', 'org-1', collector)

    expect(result.created).toBe(0)
    expect(locationInserts()).toHaveLength(0)
    // soft-delete は seenIdentifiers 付きで実行される（notInArray 条件が組まれる）
    expect(mocks.softDeleteReturningMock).toHaveBeenCalled()
  })
})
