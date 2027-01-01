import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => {
  const txReturningMock = vi.fn().mockResolvedValue([])
  const txWhereMock = vi.fn(() => ({ returning: txReturningMock }))
  const txSetMock = vi.fn((_: unknown) => ({ where: txWhereMock }))
  const txUpdateMock = vi.fn(() => ({ set: txSetMock }))
  return { txReturningMock, txWhereMock, txSetMock, txUpdateMock }
})

// DB 接続の副作用を避けるためモックする（テーブル定義のみ参照される）
vi.mock('@seiton/db', () => ({
  identityLocations: {},
  identityCredentials: {},
  integrations: {},
}))

import {
  escapeLikePattern,
  extractSetterEmail,
  loadIntegrationOfType,
  scannedDetailsChanged,
  softDeleteMissingLocations,
  shouldUpdateLastUsedAt,
  stableStringify,
  syncCredentialPresence,
  issuerExpiryChanged,
  upsertScannedLocation,
} from './scan-helpers'

describe('escapeLikePattern', () => {
  it('LIKE のメタ文字（_ % \\）をエスケープする', () => {
    expect(escapeLikePattern('api_gateway')).toBe('api\\_gateway')
    expect(escapeLikePattern('100%')).toBe('100\\%')
    expect(escapeLikePattern('a\\b')).toBe('a\\\\b')
  })

  it('メタ文字を含まない値はそのまま返す', () => {
    expect(escapeLikePattern('my-worker')).toBe('my-worker')
    expect(escapeLikePattern('0123456789abcdef')).toBe('0123456789abcdef')
  })
})

describe('softDeleteMissingLocations', () => {
  const tx = { update: mocks.txUpdateMock } as unknown as Parameters<typeof softDeleteMissingLocations>[0]

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.txReturningMock.mockResolvedValue([])
  })

  it('archivedAt / updatedAt を設定して削除件数を返す', async () => {
    mocks.txReturningMock.mockResolvedValue([{ id: 'loc-1', name: null, rawMetadata: null }, { id: 'loc-2' }])

    const deleted = await softDeleteMissingLocations(tx, {
      integrationId: 'int-1',
      seenIdentifiers: ['a', 'b'],
    })

    expect(deleted).toBe(2)
    expect(mocks.txUpdateMock).toHaveBeenCalledTimes(1)
    expect(mocks.txSetMock).toHaveBeenCalledWith({
      archivedAt: expect.any(Date),
      archivedReason: null,
      updatedAt: expect.any(Date),
    })
  })

  it('seenIdentifiers が空でも UPDATE を実行する（全件検出されなかった扱い）', async () => {
    mocks.txReturningMock.mockResolvedValue([{ id: 'loc-1', name: null, rawMetadata: null }])

    const deleted = await softDeleteMissingLocations(tx, {
      integrationId: 'int-1',
      seenIdentifiers: [],
    })

    expect(deleted).toBe(1)
    expect(mocks.txUpdateMock).toHaveBeenCalledTimes(1)
  })
})

describe('shouldUpdateLastUsedAt', () => {
  const older = new Date('2026-07-01T00:00:00Z')
  const newer = new Date('2026-08-01T00:00:00Z')

  it('取得できなかった場合は既存の値を消さない', () => {
    expect(shouldUpdateLastUsedAt(older, null)).toBe(false)
    expect(shouldUpdateLastUsedAt(null, null)).toBe(false)
  })

  it('既存が未設定なら書き込む', () => {
    expect(shouldUpdateLastUsedAt(null, newer)).toBe(true)
  })

  it('前進する場合のみ書き込む', () => {
    expect(shouldUpdateLastUsedAt(older, newer)).toBe(true)
    expect(shouldUpdateLastUsedAt(newer, older)).toBe(false)
    expect(shouldUpdateLastUsedAt(newer, new Date(newer))).toBe(false)
  })
})

describe('issuerExpiryChanged', () => {
  const date = new Date('2027-01-01T00:00:00Z')

  it.each([
    ['同じ日時', date, new Date(date), false],
    ['どちらも期限なし', null, null, false],
    ['新しく期限が付いた', null, date, true],
    ['期限がなくなった', date, null, true],
    ['期限が変わった', date, new Date('2028-01-01T00:00:00Z'), true],
  ])('%s', (_label, stored, fetched, expected) => {
    expect(issuerExpiryChanged(stored, fetched)).toBe(expected)
  })
})

describe('syncCredentialPresence', () => {
  const tx = { update: mocks.txUpdateMock } as unknown as Parameters<typeof syncCredentialPresence>[0]
  const base = {
    organizationId: 'org-1',
    integrationId: 'int-1',
    keyTypeId: 'kt-1',
    now: new Date('2026-09-02T00:00:00Z'),
  }

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('居た行を「存在」として更新し、居なかった行に消失時刻を付ける', async () => {
    await syncCredentialPresence(tx, { ...base, seenCredentialIds: ['c-1', 'c-2'], complete: true })

    expect(mocks.txUpdateMock).toHaveBeenCalledTimes(2)
    // 1 回目: 居た行（消失をクリア・同期時刻を更新。source_integration_id は COALESCE で未設定時のみ付与）
    const seenSet = mocks.txSetMock.mock.calls[0]![0] as Record<string, unknown>
    expect(seenSet['issuerMissingSince']).toBeNull()
    expect(seenSet['issuerSyncedAt']).toEqual(base.now)
    expect(seenSet['sourceIntegrationId']).toBeDefined()
    // 2 回目: 居なかった行（消失時刻をセット）
    const missingSet = mocks.txSetMock.mock.calls[1]![0] as Record<string, unknown>
    expect(missingSet['issuerMissingSince']).toEqual(base.now)
    expect(missingSet['issuerSyncedAt']).toEqual(base.now)
  })

  it('取得が不完全（complete=false）なら消失判定を行わず、居た行の更新だけを行う', async () => {
    await syncCredentialPresence(tx, { ...base, seenCredentialIds: ['c-1'], complete: false })

    expect(mocks.txUpdateMock).toHaveBeenCalledTimes(1)
    const seenSet = mocks.txSetMock.mock.calls[0]![0] as Record<string, unknown>
    expect(seenSet['issuerMissingSince']).toBeNull()
  })

  it('居た行が 0 件でも取得が完全なら、同期中の行はすべて消失として扱う', async () => {
    await syncCredentialPresence(tx, { ...base, seenCredentialIds: [], complete: true })

    expect(mocks.txUpdateMock).toHaveBeenCalledTimes(1)
    const missingSet = mocks.txSetMock.mock.calls[0]![0] as Record<string, unknown>
    expect(missingSet['issuerMissingSince']).toEqual(base.now)
  })

  it('居た行が 0 件かつ取得が不完全なら何もしない', async () => {
    await syncCredentialPresence(tx, { ...base, seenCredentialIds: [], complete: false })

    expect(mocks.txUpdateMock).not.toHaveBeenCalled()
  })

  it('status / issuer_status には触れない', async () => {
    await syncCredentialPresence(tx, { ...base, seenCredentialIds: ['c-1'], complete: true })

    for (const call of mocks.txSetMock.mock.calls) {
      const values = call[0] as Record<string, unknown>
      expect(values).not.toHaveProperty('status')
      expect(values).not.toHaveProperty('issuerStatus')
    }
  })

  it('issuerStatusById を渡した行は発行元の状態ごとにまとめて issuer_status も更新し、残りは状態に触れずまとめて更新する', async () => {
    await syncCredentialPresence(tx, {
      ...base,
      seenCredentialIds: ['c-1', 'c-2', 'c-3', 'c-4'],
      issuerStatusById: new Map([
        ['c-1', 'active'],
        ['c-2', 'inactive'],
        ['c-3', 'active'],
      ]),
      complete: true,
    })

    // active（c-1, c-3）・inactive（c-2）の状態別更新 + c-4 の一括更新 + 消失判定 = 4 回
    expect(mocks.txUpdateMock).toHaveBeenCalledTimes(4)
    const sets = mocks.txSetMock.mock.calls.map((call) => call[0] as Record<string, unknown>)
    expect(sets[0]).toMatchObject({ issuerStatus: 'active', issuerMissingSince: null })
    expect(sets[1]).toMatchObject({ issuerStatus: 'inactive', issuerMissingSince: null })
    expect(sets[2]).not.toHaveProperty('issuerStatus')
    expect(sets[2]).toMatchObject({ issuerMissingSince: null, issuerSyncedAt: base.now })
    expect(sets[3]).toMatchObject({ issuerMissingSince: base.now })
    // 突合キー（issuer_credential_id）と台帳の status はどの経路でも書かない
    for (const values of sets) {
      expect(values).not.toHaveProperty('status')
      expect(values).not.toHaveProperty('issuerCredentialId')
    }
  })
})

describe('scannedDetailsChanged', () => {
  it('jsonb で並び替えられたキー順の違いは差分とみなさない', () => {
    const stored = { source: 'scanner', details: { status: 'active', createdAt: 'x', workspaceId: 'w', workspaceName: 'P', createdByUserId: 'u' } }
    const next = { status: 'active', workspaceId: 'w', workspaceName: 'P', createdAt: 'x', createdByUserId: 'u' }
    expect(scannedDetailsChanged(stored, next)).toBe(false)
  })

  it('値の違い・details の欠落は差分とみなす', () => {
    expect(scannedDetailsChanged({ details: { status: 'active' } }, { status: 'inactive' })).toBe(true)
    expect(scannedDetailsChanged(null, { status: 'active' })).toBe(true)
    expect(scannedDetailsChanged({ source: 'manual', freeText: 'x' }, { status: 'active' })).toBe(true)
  })

  it('stableStringify はネストした配列・オブジェクトもキー順を正規化する', () => {
    expect(stableStringify({ b: [{ y: 1, x: 2 }], a: null })).toBe('{"a":null,"b":[{"x":2,"y":1}]}')
  })
})

describe('extractSetterEmail', () => {
  it('created_by → owner → creator の順で採用する', () => {
    expect(extractSetterEmail({ created_by: 'a@example.com', owner: 'b@example.com' })).toBe('a@example.com')
    expect(extractSetterEmail({ owner: 'b@example.com', creator: 'c@example.com' })).toBe('b@example.com')
    expect(extractSetterEmail({ creator: 'c@example.com' })).toBe('c@example.com')
  })

  it('該当するタグがない・タグ自体がない場合は null', () => {
    expect(extractSetterEmail({ team: 'platform' })).toBeNull()
    expect(extractSetterEmail(null)).toBeNull()
    expect(extractSetterEmail(undefined)).toBeNull()
  })
})

describe('loadIntegrationOfType', () => {
  const findFirst = vi.fn()
  const database = { query: { integrations: { findFirst } } } as unknown as Parameters<typeof loadIntegrationOfType>[0]
  const params = { integrationId: 'int-1', organizationId: 'org-1', type: 'github', label: 'a GitHub' }

  beforeEach(() => vi.clearAllMocks())

  it('種別が一致すればインテグレーションを返す', async () => {
    findFirst.mockResolvedValue({ id: 'int-1', type: 'github' })
    await expect(loadIntegrationOfType(database, params)).resolves.toEqual({ id: 'int-1', type: 'github' })
  })

  it('見つからなければ not found の例外', async () => {
    findFirst.mockResolvedValue(undefined)
    await expect(loadIntegrationOfType(database, params)).rejects.toThrow('Integration int-1 not found')
  })

  it('種別が違えば例外', async () => {
    findFirst.mockResolvedValue({ id: 'int-1', type: 'gcp' })
    await expect(loadIntegrationOfType(database, params)).rejects.toThrow(
      'Integration int-1 is not a GitHub integration',
    )
  })
})

describe('upsertScannedLocation', () => {
  const findFirst = vi.fn()
  const insertValues = vi.fn().mockResolvedValue(undefined)
  const updateWhere = vi.fn().mockResolvedValue(undefined)
  const updateSet = vi.fn((_: unknown) => ({ where: updateWhere }))
  const tx = {
    query: { identityLocations: { findFirst } },
    insert: vi.fn(() => ({ values: insertValues })),
    update: vi.fn(() => ({ set: updateSet })),
  } as unknown as Parameters<typeof upsertScannedLocation>[0]

  const base = {
    organizationId: 'org-1',
    integrationId: 'int-1',
    type: { serviceId: 'svc-1', typeId: 'type-1' },
    identifier: 'gcp_secret_manager:proj/secret',
    name: 'Secret Manager: proj / secret',
    path: 'proj/secret',
    configUrl: 'https://console.example.com/proj/secret',
    rawMetadata: { labels: {} },
  }

  beforeEach(() => vi.clearAllMocks())

  it('未登録なら作成し created を返す', async () => {
    findFirst.mockResolvedValue(undefined)

    await expect(upsertScannedLocation(tx, base)).resolves.toBe('created')
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        integrationId: 'int-1',
        serviceId: 'svc-1',
        typeId: 'type-1',
        identifier: base.identifier,
        path: 'proj/secret',
        configUrl: base.configUrl,
        name: base.name,
        rawMetadata: { labels: {}, generatedName: base.name },
      }),
    )
  })

  it('既存なら最終検出日時と付帯情報を更新し、アーカイブを解除して updated を返す', async () => {
    findFirst.mockResolvedValue({ id: 'loc-1', name: null, rawMetadata: null })

    await expect(upsertScannedLocation(tx, base)).resolves.toBe('updated')
    expect(updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ configUrl: base.configUrl, rawMetadata: { labels: {}, generatedName: base.name }, archivedAt: null }),
    )
  })

  it('setterEmail を省略した場合は作成・更新のどちらでも書き込まない', async () => {
    findFirst.mockResolvedValue(undefined)
    await upsertScannedLocation(tx, base)
    expect(insertValues.mock.calls[0]![0]).not.toHaveProperty('setterEmail')

    findFirst.mockResolvedValue({ id: 'loc-1', name: null, rawMetadata: null })
    await upsertScannedLocation(tx, base)
    expect(updateSet.mock.calls[0]![0]).not.toHaveProperty('setterEmail')
  })

  it('setterEmail を渡した場合は null も含めて書き込む', async () => {
    findFirst.mockResolvedValue(undefined)
    await upsertScannedLocation(tx, { ...base, setterEmail: 'a@example.com' })
    expect(insertValues).toHaveBeenCalledWith(expect.objectContaining({ setterEmail: 'a@example.com' }))

    findFirst.mockResolvedValue({ id: 'loc-1', name: null, rawMetadata: null })
    await upsertScannedLocation(tx, { ...base, setterEmail: null })
    expect(updateSet).toHaveBeenCalledWith(expect.objectContaining({ setterEmail: null }))
  })
})
