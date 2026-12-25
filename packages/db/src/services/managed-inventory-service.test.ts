import { describe, it, expect, vi, beforeEach } from 'vitest'
import { PgDialect } from 'drizzle-orm/pg-core'

const mocks = vi.hoisted(() => {
  const insertReturning = vi.fn()
  const insertValues = vi.fn(() => ({ returning: insertReturning }))
  const insert = vi.fn(() => ({ values: insertValues }))
  const updateWhere = vi.fn()
  const updateSet = vi.fn(() => ({ where: updateWhere }))
  const update = vi.fn(() => ({ set: updateSet }))
  const deleteWhere = vi.fn()
  const del = vi.fn(() => ({ where: deleteWhere }))
  return {
    credFindFirst: vi.fn(),
    locFindFirst: vi.fn(),
    linkFindFirst: vi.fn(),
    notesFindFirst: vi.fn(),
    noteCredFindFirst: vi.fn(),
    usersFindMany: vi.fn(),
    credAdminsFindMany: vi.fn(),
    integrationsFindFirst: vi.fn(),
    presetsFindFirst: vi.fn(),
    insert,
    insertValues,
    insertReturning,
    update,
    updateSet,
    updateWhere,
    del,
    deleteWhere,
    createAuditLog: vi.fn().mockResolvedValue(undefined),
    resolveServiceKeyType: vi.fn(),
    resolveLocationType: vi.fn(),
    activatePreset: vi.fn(),
  }
})

const txQuery = {
  identityCredentials: { findFirst: mocks.credFindFirst },
  identityLocations: { findFirst: mocks.locFindFirst },
  nhiLinks: { findFirst: mocks.linkFindFirst },
  notes: { findFirst: mocks.notesFindFirst },
  noteCredentials: { findFirst: mocks.noteCredFindFirst },
  users: { findMany: mocks.usersFindMany },
  credentialAdmins: { findMany: mocks.credAdminsFindMany },
}

const tx = {
  query: txQuery,
  insert: mocks.insert,
  update: mocks.update,
  delete: mocks.del,
}

vi.mock('../index', () => ({
  db: {
    query: {
      ...({} as Record<string, never>),
      identityCredentials: { findFirst: mocks.credFindFirst },
      identityLocations: { findFirst: mocks.locFindFirst },
      integrations: { findFirst: mocks.integrationsFindFirst },
      servicePresets: { findFirst: mocks.presetsFindFirst },
    },
    transaction: async (fn: (t: unknown) => Promise<unknown>) => fn(tx),
  },
}))

vi.mock('../audit-log-helper', () => ({ createAuditLog: mocks.createAuditLog }))

vi.mock('./service-config-service', () => ({
  resolveServiceKeyType: mocks.resolveServiceKeyType,
  resolveLocationType: mocks.resolveLocationType,
  activatePreset: mocks.activatePreset,
  ServiceConfigError: class ServiceConfigError extends Error {
    constructor(
      message: string,
      public readonly code: string,
    ) {
      super(message)
    }
  },
}))

import {
  syncManagedInventory,
  releaseManagedInventoryInTx,
  assertNotManagedByIntegration,
  ManagedInventoryError,
} from './managed-inventory-service'
import { AUDIT_ACTIONS } from '../audit-log-constants'
import { identityCredentials } from '../schema/identity-credentials'
import { identityLocations } from '../schema/identity-locations'
import { notes } from '../schema/notes'
import { noteAdmins } from '../schema/note-admins'

const baseParams = {
  organizationId: 'org-1',
  integrationId: 'int-1',
  integrationType: 'gcp',
  integrationDisplayName: 'Google Cloud (production)',
  identifierHint: 'key-id-aaaa',
  credentialConfigUrl: 'https://console.cloud.google.com/iam-admin/serviceaccounts?project=p1',
  userId: 'user-1',
  userEmail: 'user@example.com',
  actorType: 'user' as const,
  actorId: 'user-1',
}

/** テーブルオブジェクトごとの insert().values() 呼び出しを取り出す */
function insertedValuesFor(table: unknown): Record<string, unknown>[] {
  const insertCalls = mocks.insert.mock.calls as unknown[][]
  const valueCalls = mocks.insertValues.mock.calls as unknown[][]
  const result: Record<string, unknown>[] = []
  insertCalls.forEach((call, i) => {
    if (call[0] === table) {
      const values = valueCalls[i]?.[0]
      if (values) result.push(values as Record<string, unknown>)
    }
  })
  return result
}

/** update().set() の n 回目の引数を取り出す */
function updateSetArg(index: number): Record<string, unknown> {
  const calls = mocks.updateSet.mock.calls as unknown[][]
  return (calls[index]?.[0] ?? {}) as Record<string, unknown>
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.resolveServiceKeyType.mockResolvedValue({ serviceId: 'svc-gcp', keyTypeId: 'kt-sa' })
  mocks.resolveLocationType.mockResolvedValue({ serviceId: 'svc-seiton', typeId: 'type-store' })
  mocks.usersFindMany.mockResolvedValue([])
  mocks.credAdminsFindMany.mockResolvedValue([])
  mocks.insertReturning.mockResolvedValue([
    { id: 'note-1', title: 'seiton インテグレーション認証情報' },
  ])
})

describe('syncManagedInventory: 生成', () => {
  it('管理レコードがなければ Credential / Location / システムノートを生成する', async () => {
    mocks.credFindFirst
      .mockResolvedValueOnce(undefined) // 管理 Credential なし
      .mockResolvedValueOnce(undefined) // 同一キーの既存行なし
    mocks.locFindFirst.mockResolvedValueOnce(undefined)
    mocks.linkFindFirst.mockResolvedValueOnce(undefined)
    mocks.notesFindFirst
      .mockResolvedValueOnce(undefined) // system_key で検索
      .mockResolvedValueOnce(undefined) // タイトル衝突なし
    mocks.noteCredFindFirst.mockResolvedValueOnce(undefined)

    const result = await syncManagedInventory(baseParams)

    expect(result?.outcome).toBe('created')

    const credValues = insertedValuesFor(identityCredentials)
    expect(credValues).toHaveLength(1)
    expect(credValues[0]).toMatchObject({
      organizationId: 'org-1',
      serviceId: 'svc-gcp',
      keyTypeId: 'kt-sa',
      // 名前は作成時にインテグレーション名から自動生成する
      name: 'seiton 連携: Google Cloud (production)',
      identifierHint: 'key-id-aaaa',
      managedIntegrationId: 'int-1',
      sensitivityLevel: 'high',
      rotationPeriodDays: 90,
      ownerUserId: 'user-1',
      enrichmentSource: 'integration',
    })

    const locValues = insertedValuesFor(identityLocations)
    expect(locValues).toHaveLength(1)
    expect(locValues[0]).toMatchObject({
      organizationId: 'org-1',
      serviceId: 'svc-seiton',
      typeId: 'type-store',
      // 画面に出るため、表示名をもとにした人が読める識別子にする
      identifier: 'seiton / Google Cloud (production)',
      path: 'integrations/int-1',
      managedIntegrationId: 'int-1',
      setterEmail: 'user@example.com',
    })

    const noteValues = insertedValuesFor(notes)
    expect(noteValues).toHaveLength(1)
    expect(noteValues[0]).toMatchObject({
      systemKey: 'integration_credentials',
      category: 'system',
      createdBy: 'user-1',
    })

    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.INTEGRATION_MANAGED_INVENTORY_CREATE,
        resourceId: 'int-1',
      }),
      tx,
    )
  })

  it('system 操作で作るシステムノートの管理者は、組織の有効な管理者だけにする', async () => {
    mocks.credFindFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined)
    mocks.locFindFirst.mockResolvedValueOnce(undefined)
    mocks.linkFindFirst.mockResolvedValueOnce(undefined)
    mocks.notesFindFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined)
    mocks.noteCredFindFirst.mockResolvedValueOnce(undefined)
    mocks.usersFindMany.mockResolvedValue([{ id: 'admin-1' }, { id: 'admin-2' }])

    await syncManagedInventory({
      ...baseParams,
      userId: null,
      userEmail: null,
      actorType: 'system',
      actorId: 'system',
    })

    // 検索条件: 自組織・admin ロール・無効化されていない
    // （無効化されたユーザーはサインインできず、ノートを管理できない）
    const findManyCalls = mocks.usersFindMany.mock.calls as unknown as Array<[{ where: never }]>
    const query = new PgDialect().sqlToQuery(findManyCalls[0]![0].where)
    expect(query.sql).toBe(
      '("users"."organization_id" = $1 and "users"."role" = $2 and "users"."deactivated_at" is null)',
    )
    expect(query.params).toEqual(['org-1', 'admin'])

    // 検索で返ったユーザー全員を、ノートの管理者にする
    const adminRows = insertedValuesFor(noteAdmins)[0] as unknown as Array<{ userId: string }>
    expect(adminRows.map((row) => row.userId)).toEqual(['admin-1', 'admin-2'])
  })

  it('同名の active なノートがあればタイトルに連番を付ける', async () => {
    mocks.credFindFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce(undefined)
    mocks.locFindFirst.mockResolvedValueOnce(undefined)
    mocks.linkFindFirst.mockResolvedValueOnce(undefined)
    mocks.notesFindFirst
      .mockResolvedValueOnce(undefined) // system_key で検索
      .mockResolvedValueOnce({ id: 'other' }) // 初期タイトルは衝突
      .mockResolvedValueOnce(undefined) // (2) は空き
    mocks.noteCredFindFirst.mockResolvedValueOnce(undefined)

    await syncManagedInventory(baseParams)

    const noteValues = insertedValuesFor(notes)
    expect(noteValues[0]?.['title']).toBe('seiton インテグレーション認証情報 (2)')
  })

  it('対象外のインテグレーション種別（aws）は何もしない', async () => {
    const result = await syncManagedInventory({ ...baseParams, integrationType: 'aws' })
    expect(result).toBeNull()
    expect(mocks.insert).not.toHaveBeenCalled()
  })
})

describe('syncManagedInventory: 採用（adoption）', () => {
  it('同一キーのスキャナ製行があれば新規作成せず採用し、デフォルト値を上書きする', async () => {
    mocks.credFindFirst
      .mockResolvedValueOnce(undefined) // 管理 Credential なし
      .mockResolvedValueOnce({
        // スキャナが先に検出していた行
        id: 'cred-scanner',
        identifierHint: 'key-id-aaaa',
        name: null,
        enrichmentSource: 'scanner',
        enrichedBy: null,
        ownerUserId: null,
        lastRotatedAt: null,
      })
    mocks.locFindFirst.mockResolvedValueOnce(undefined)
    mocks.linkFindFirst.mockResolvedValueOnce(undefined)
    mocks.notesFindFirst.mockResolvedValueOnce({
      id: 'note-1',
      title: 'seiton インテグレーション認証情報',
    })
    mocks.noteCredFindFirst.mockResolvedValueOnce(undefined)

    const result = await syncManagedInventory(baseParams)

    expect(result?.outcome).toBe('adopted')
    expect(result?.credentialId).toBe('cred-scanner')
    expect(insertedValuesFor(identityCredentials)).toHaveLength(0)
    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        managedIntegrationId: 'int-1',
        // 過去に revoke 済みの行でも、seiton が現に使用中のキーになるため active へ戻す
        status: 'active',
        // 名前が未設定の行にだけ自動生成名を補う
        name: 'seiton 連携: Google Cloud (production)',
        purpose: expect.stringContaining('seiton の Google Cloud 連携'),
        sensitivityLevel: 'high',
        rotationPeriodDays: 90,
        ownerUserId: 'user-1',
      }),
    )
  })

  it('人手で enrichment 済みの行を採用する場合はメタデータを保持する', async () => {
    mocks.credFindFirst.mockResolvedValueOnce(undefined).mockResolvedValueOnce({
      id: 'cred-human',
      identifierHint: 'key-id-aaaa',
      name: '人が付けた名前',
      enrichmentSource: 'web',
      enrichedBy: 'user-9',
      ownerUserId: 'user-9',
      lastRotatedAt: new Date('2026-01-01'),
    })
    mocks.locFindFirst.mockResolvedValueOnce(undefined)
    mocks.linkFindFirst.mockResolvedValueOnce(undefined)
    mocks.notesFindFirst.mockResolvedValueOnce({ id: 'note-1', title: 't' })
    mocks.noteCredFindFirst.mockResolvedValueOnce(undefined)

    await syncManagedInventory(baseParams)

    const setArg = updateSetArg(0)
    expect(setArg['managedIntegrationId']).toBe('int-1')
    expect(setArg).not.toHaveProperty('purpose')
    expect(setArg).not.toHaveProperty('sensitivityLevel')
    expect(setArg).not.toHaveProperty('ownerUserId')
    // 既に付いている名前は上書きしない
    expect(setArg).not.toHaveProperty('name')
  })
})

describe('syncManagedInventory: ローテーション', () => {
  it('キー ID が変わったら旧行を解放して新行を作成し、リンクを付け替える', async () => {
    const oldCredential = {
      id: 'cred-old',
      identifierHint: 'key-id-aaaa',
      purpose: 'seiton の Google Cloud 連携（自動スキャン）に使用',
      sensitivityLevel: 'high',
      rotationPeriodDays: 90,
      ownerUserId: 'user-1',
      ownerTeamId: null,
      enrichmentSource: 'integration',
      enrichedBy: null,
    }
    mocks.credFindFirst
      .mockResolvedValueOnce(oldCredential) // 管理 Credential（旧キー）
      .mockResolvedValueOnce(undefined) // 新キーの既存行なし → 新規作成
      .mockResolvedValueOnce({
        // 作成後の再読み込み
        id: 'cred-new',
        ownerUserId: 'user-1',
        ownerTeamId: null,
      })
    mocks.credAdminsFindMany.mockResolvedValueOnce([{ userId: 'user-1' }]) // 旧行の管理者
    mocks.credAdminsFindMany.mockResolvedValueOnce([{ userId: 'user-1' }]) // 新行の管理者（コピー済み）
    mocks.locFindFirst
      .mockResolvedValueOnce({ id: 'loc-1' }) // ローテ処理内の管理 Location 取得
      .mockResolvedValueOnce({
        id: 'loc-1',
        identifier: 'seiton / Google Cloud (production)',
        path: 'integrations/int-1',
        archivedAt: null,
      }) // ensureManagedLocation
    mocks.linkFindFirst.mockResolvedValueOnce(undefined) // 新行とのリンクは未作成
    mocks.notesFindFirst.mockResolvedValueOnce({ id: 'note-1', title: 't' })
    mocks.noteCredFindFirst.mockResolvedValueOnce(undefined)

    const result = await syncManagedInventory({
      ...baseParams,
      identifierHint: 'key-id-bbbb',
    })

    expect(result?.outcome).toBe('rotated')

    // 旧行の解放（managed_integration_id クリア + purpose 追記）
    const releaseSet = updateSetArg(0)
    expect(releaseSet['managedIntegrationId']).toBeNull()
    expect(releaseSet['purpose']).toContain('ローテーション済み')

    // 新しいキーを預けた時刻は分岐によらず必ず記録される（§5.2）
    const inheritSet = updateSetArg(1)
    expect(inheritSet['lastRotatedAt']).toBeInstanceOf(Date)

    // 新キーの行が作成される
    const credValues = insertedValuesFor(identityCredentials)
    expect(credValues).toHaveLength(1)
    expect(credValues[0]).toMatchObject({
      identifierHint: 'key-id-bbbb',
      managedIntegrationId: 'int-1',
    })

    // 旧行と管理 Location のリンクが削除される
    expect(mocks.del).toHaveBeenCalled()

    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.INTEGRATION_MANAGED_INVENTORY_UPDATE,
        before: { credentialId: 'cred-old' },
      }),
      tx,
    )
  })

  it('アーカイブ済みシステムノートは管理メンバーを持たせる前に active へ復元される', async () => {
    mocks.credFindFirst.mockResolvedValueOnce({
      id: 'cred-1',
      identifierHint: 'key-id-aaaa',
      configUrl: baseParams.credentialConfigUrl,
    })
    mocks.locFindFirst.mockResolvedValueOnce({
      id: 'loc-1',
      identifier: 'seiton / Google Cloud (production)',
      path: 'integrations/int-1',
      archivedAt: null,
    })
    mocks.linkFindFirst.mockResolvedValueOnce({ id: 'link-1' })
    mocks.notesFindFirst
      .mockResolvedValueOnce({
        id: 'note-1',
        title: 'seiton インテグレーション認証情報',
        status: 'archived',
      })
      .mockResolvedValueOnce(undefined) // 復元先タイトルの衝突なし
    mocks.updateWhere.mockReturnValue({
      returning: vi
        .fn()
        .mockResolvedValue([
          { id: 'note-1', title: 'seiton インテグレーション認証情報', status: 'active' },
        ]),
    })
    mocks.noteCredFindFirst.mockResolvedValueOnce({ id: 'nc-1' })

    await syncManagedInventory(baseParams)

    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'active' }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.NOTE_UPDATE,
        resourceId: 'note-1',
        before: expect.objectContaining({ status: 'archived' }),
        after: expect.objectContaining({ status: 'active' }),
      }),
      tx,
    )
  })

  it('同一キーの再アップロードでは何も変更しない（repaired）', async () => {
    mocks.credFindFirst.mockResolvedValueOnce({
      id: 'cred-1',
      identifierHint: 'key-id-aaaa',
      configUrl: baseParams.credentialConfigUrl,
    })
    mocks.locFindFirst.mockResolvedValueOnce({
      id: 'loc-1',
      identifier: 'seiton / Google Cloud (production)',
      path: 'integrations/int-1',
      archivedAt: null,
    })
    mocks.linkFindFirst.mockResolvedValueOnce({ id: 'link-1' })
    mocks.notesFindFirst.mockResolvedValueOnce({ id: 'note-1', title: 't' })
    mocks.noteCredFindFirst.mockResolvedValueOnce({ id: 'nc-1' })

    const result = await syncManagedInventory(baseParams)

    expect(result?.outcome).toBe('repaired')
    expect(mocks.insert).not.toHaveBeenCalled()
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })
})

describe('releaseManagedInventoryInTx: 解除', () => {
  const managedCredential = { id: 'cred-1', managedIntegrationId: 'int-1' }
  const managedLocation = {
    id: 'loc-1',
    identifier: 'int-1',
    serviceId: 'svc-seiton',
    typeId: 'type-store',
  }

  it('管理 Location を削除し、Credential は通常化して残す', async () => {
    mocks.credFindFirst.mockResolvedValueOnce(managedCredential)
    mocks.locFindFirst.mockResolvedValueOnce(managedLocation)

    await releaseManagedInventoryInTx(tx as never, {
      integrationId: 'int-1',
      organizationId: 'org-1',
      deleteCredential: false,
      actorType: 'user',
      actorId: 'user-1',
    })

    // Location（リンク・管理者含む）は物理削除、Credential は managed フラグのみ解除
    expect(mocks.del).toHaveBeenCalledTimes(3)
    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ managedIntegrationId: null }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: AUDIT_ACTIONS.INTEGRATION_MANAGED_INVENTORY_RELEASE,
        before: { credentialId: 'cred-1', locationId: 'loc-1' },
        after: { credentialDeleted: false },
      }),
      tx,
    )
  })

  it('deleteCredential=true では管理 Credential も削除する', async () => {
    mocks.credFindFirst.mockResolvedValueOnce(managedCredential)
    mocks.locFindFirst.mockResolvedValueOnce(managedLocation)

    await releaseManagedInventoryInTx(tx as never, {
      integrationId: 'int-1',
      organizationId: 'org-1',
      deleteCredential: true,
      actorType: 'user',
      actorId: 'user-1',
    })

    // location 側 3 回 + credential 側 4 回（admins / note_credentials / nhi_links / 本体）
    expect(mocks.del).toHaveBeenCalledTimes(7)
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it("deleteCredential='phantom-only' は identifier_hint が null のレコードのみ削除する", async () => {
    mocks.credFindFirst.mockResolvedValueOnce({ ...managedCredential, identifierHint: null })
    mocks.locFindFirst.mockResolvedValueOnce(managedLocation)

    await releaseManagedInventoryInTx(tx as never, {
      integrationId: 'int-1',
      organizationId: 'org-1',
      deleteCredential: 'phantom-only',
      actorType: 'user',
      actorId: 'user-1',
    })

    // 実体（預かったキー）を指さないレコードなので削除する
    expect(mocks.del).toHaveBeenCalledTimes(7)
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ after: { credentialDeleted: true } }),
      tx,
    )
  })

  it("deleteCredential='phantom-only' でも identifier_hint があるレコードは通常化して残す", async () => {
    mocks.credFindFirst.mockResolvedValueOnce({
      ...managedCredential,
      identifierHint: 'key-id-aaaa',
    })
    mocks.locFindFirst.mockResolvedValueOnce(managedLocation)

    await releaseManagedInventoryInTx(tx as never, {
      integrationId: 'int-1',
      organizationId: 'org-1',
      deleteCredential: 'phantom-only',
      actorType: 'user',
      actorId: 'user-1',
    })

    // 物理キーは失効していないため棚卸し対象として残す（キー方式→キーレス切り替え）
    expect(mocks.del).toHaveBeenCalledTimes(3)
    expect(mocks.updateSet).toHaveBeenCalledWith(
      expect.objectContaining({ managedIntegrationId: null }),
    )
    expect(mocks.createAuditLog).toHaveBeenCalledWith(
      expect.objectContaining({ after: { credentialDeleted: false } }),
      tx,
    )
  })

  it('管理レコードが存在しなければ何もしない', async () => {
    mocks.credFindFirst.mockResolvedValueOnce(undefined)
    mocks.locFindFirst.mockResolvedValueOnce(undefined)

    await releaseManagedInventoryInTx(tx as never, {
      integrationId: 'int-1',
      organizationId: 'org-1',
      deleteCredential: false,
      actorType: 'user',
      actorId: 'user-1',
    })

    expect(mocks.del).not.toHaveBeenCalled()
    expect(mocks.createAuditLog).not.toHaveBeenCalled()
  })
})

describe('assertNotManagedByIntegration: ロック判定', () => {
  it('managed_integration_id が null / undefined なら何もしない', async () => {
    await expect(assertNotManagedByIntegration(null, '削除')).resolves.toBeUndefined()
    await expect(assertNotManagedByIntegration(undefined, '削除')).resolves.toBeUndefined()
    expect(mocks.integrationsFindFirst).not.toHaveBeenCalled()
  })

  it('セットされていればインテグレーション名入りの 409 相当エラーを投げる', async () => {
    mocks.integrationsFindFirst.mockResolvedValueOnce({
      id: 'int-1',
      displayName: 'Google Cloud (production)',
    })

    await expect(
      assertNotManagedByIntegration('int-1', 'この Credential を削除・Revoke'),
    ).rejects.toMatchObject({
      name: 'ManagedInventoryError',
      code: 'MANAGED_BY_INTEGRATION',
      integrationId: 'int-1',
      message: expect.stringContaining('Google Cloud (production)'),
    })
  })

  it('ManagedInventoryError として instanceof 判定できる', async () => {
    mocks.integrationsFindFirst.mockResolvedValueOnce({ id: 'int-1', displayName: 'X' })
    try {
      await assertNotManagedByIntegration('int-1', '削除')
      expect.unreachable()
    } catch (err) {
      expect(err).toBeInstanceOf(ManagedInventoryError)
    }
  })
})
