import { createId } from '@paralleldrive/cuid2'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  auditLogs,
  createIntegration,
  credentialAdmins,
  credentialKeyTypes,
  db,
  discardCreatedIntegration,
  disconnectIntegration,
  identityCredentials,
  identityLocations,
  integrations,
  locationAdmins,
  locationTypes,
  nhiLinks,
  noteCredentials,
  notes,
  organizations,
  scanLogs,
  services,
  users,
} from '../index'

/**
 * 切断で何を消し、何を残すかは where 句と FK で決まるため、実 DB で確かめる
 *（spec-inventory-lifecycle.md §8。組織の分離は tenant-isolation.integration.test.ts）
 */
describe('接続の作成と切断（実 DB）', () => {
  let organizationId: string
  let userId: string
  let serviceId: string
  let keyTypeId: string
  let typeId: string
  let noteId: string
  let target: string
  let otherIntegration: string

  beforeEach(async () => {
    ;[organizationId, userId, serviceId, keyTypeId, typeId, noteId] = Array.from({ length: 6 }, () => createId()) as [
      string, string, string, string, string, string,
    ]
    await db.insert(organizations).values({ id: organizationId, name: 'itest' })
    await db.insert(users).values({ id: userId, organizationId, email: `${userId}@example.com`, name: 'itest' })
    await db.insert(services).values({ id: serviceId, organizationId, name: 'Svc' })
    await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'API Key' })
    await db.insert(locationTypes).values({ id: typeId, serviceId, name: 'Repository' })
    await db.insert(notes).values({ id: noteId, organizationId, title: 'Note' })
    deleteCredential.mockReset().mockResolvedValue(undefined)
    target = (await connect()).id
    otherIntegration = (await connect()).id
  })

  const user = () => ({ actorType: 'user', actorId: userId }) as const
  // 書き込みの直前の検査で落ちる実行者。変更履歴だけを失敗させる
  const invalidActor = { actorType: 'user', actorId: '' } as const
  const connect = (actor: { actorType: 'user'; actorId: string } = user()) =>
    createIntegration({ organizationId, type: 'github', displayName: 'itest', config: { appId: '1' }, actor })
  const deleteCredential = vi.fn<() => Promise<void>>()
  const disconnect = (deleteAssociatedData: boolean, actor: { actorType: 'user'; actorId: string } = user()) =>
    disconnectIntegration({ organizationId, integrationId: target, deleteAssociatedData, deleteCredential, actor })
  const integrationIds = async () =>
    (await db.select().from(integrations).where(eq(integrations.organizationId, organizationId))).map(({ id }) => id).sort()
  const history = (integrationId: string) =>
    db
      .select({ action: auditLogs.action, actorId: auditLogs.actorId, before: auditLogs.before, after: auditLogs.after })
      .from(auditLogs)
      .where(and(
        eq(auditLogs.organizationId, organizationId),
        eq(auditLogs.resourceType, 'integration'),
        eq(auditLogs.resourceId, integrationId),
      ))
      .orderBy(asc(auditLogs.createdAt))

  async function addLocation(name: string, values: Partial<typeof identityLocations.$inferInsert>) {
    const id = createId()
    await db.insert(identityLocations).values({
      id, organizationId, serviceId, typeId, identifier: name, path: name, ...values,
    })
    await db.insert(locationAdmins).values({ id: createId(), locationId: id, userId })
    return id
  }

  async function addCredential(
    name: string,
    values: Partial<typeof identityCredentials.$inferInsert>,
    locationIds: string[] = [],
  ) {
    const id = createId()
    await db.insert(identityCredentials).values({ id, organizationId, serviceId, keyTypeId, name, ...values })
    await db.insert(credentialAdmins).values({ id: createId(), credentialId: id, userId })
    await db.insert(noteCredentials).values({ id: createId(), noteId, credentialId: id })
    for (const locationId of locationIds) {
      await db.insert(nhiLinks).values({ id: createId(), locationId, credentialId: id })
    }
  }

  async function addScanLog(integrationId: string, org = organizationId) {
    await db.insert(scanLogs).values({
      id: createId(), organizationId: org, integrationId, status: 'success', startedAt: new Date(),
    })
  }

  /** 消える・残るを名前で比べる。admins / notes / links は、対象に付いていた行の件数 */
  async function inventory() {
    const credentials = await db.select().from(identityCredentials).where(eq(identityCredentials.organizationId, organizationId))
    const locations = await db.select().from(identityLocations).where(eq(identityLocations.organizationId, organizationId))
    const credentialIds = credentials.map(({ id }) => id)
    const [admins, noted, links, logs] = await Promise.all([
      db.select().from(credentialAdmins).where(inArray(credentialAdmins.credentialId, credentialIds)),
      db.select().from(noteCredentials).where(eq(noteCredentials.noteId, noteId)),
      db.select().from(nhiLinks).where(inArray(nhiLinks.credentialId, credentialIds)),
      db.select().from(scanLogs).where(inArray(scanLogs.integrationId, [target, otherIntegration])),
    ])
    const name = (id: string) => credentials.find((row) => row.id === id)?.name
    const identifier = (id: string) => locations.find((row) => row.id === id)?.identifier
    return {
      credentials: Object.fromEntries(credentials.map((row) => [row.name, row.sourceIntegrationId])),
      locations: locations.map((row) => row.identifier).sort(),
      admins: admins.map((row) => name(row.credentialId)).sort(),
      notes: noted.map((row) => name(row.credentialId)).sort(),
      links: links.map((row) => `${name(row.credentialId)} → ${identifier(row.locationId)}`).sort(),
      scanLogs: logs.map((row) => (row.integrationId === target ? 'target' : 'other')).sort(),
    }
  }

  /** 削除する 3 種類と、似ているが残す 5 種類を並べる */
  async function seedInventory() {
    const detected = await addLocation('detected', { integrationId: target })
    const elsewhere = await addLocation('elsewhere', { integrationId: otherIntegration })
    await addLocation('managed-target', { managedIntegrationId: target })
    const scanner = { enrichmentSource: 'scanner' }

    await addCredential('scanned-linked', { ...scanner, sourceIntegrationId: target }, [detected])
    await addCredential('scanned-no-location', { ...scanner, sourceIntegrationId: target })
    // 同期元を記録する前に検出したもの（spec-inventory-lifecycle.md §10）
    await addCredential('scanned-before-sync', scanner, [detected])

    await addCredential('manual-linked', { enrichmentSource: 'web' }, [detected])
    await addCredential('manual-synced', { enrichmentSource: 'web', sourceIntegrationId: target })
    await addCredential('installed-elsewhere', { ...scanner, sourceIntegrationId: target }, [detected, elsewhere])
    await addCredential('managed-by-other', { ...scanner, managedIntegrationId: otherIntegration }, [detected])
    await addCredential('scanned-by-other', { ...scanner, sourceIntegrationId: otherIntegration }, [elsewhere])

    await addCredential('managed-target', { enrichmentSource: 'integration', managedIntegrationId: target })
    await addScanLog(target)
    await addScanLog(otherIntegration)
  }

  it('作成した接続は接続中になり、取り消すとその接続だけが消える', async () => {
    const created = await connect()
    expect(created).toMatchObject({ organizationId, type: 'github', status: 'active', config: { appId: '1' } })

    await discardCreatedIntegration({ integrationId: created.id, organizationId, actor: user() })

    expect(await integrationIds()).toEqual([target, otherIntegration].sort())
    expect(await history(created.id)).toEqual([
      { action: 'integration.create', actorId: userId, before: null, after: { type: 'github', displayName: 'itest', config: { appId: '1' } } },
      { action: 'integration.create_cancel', actorId: userId, before: { type: 'github', displayName: 'itest' }, after: null },
    ])
  })

  it.each([
    ['データを保持する切断', false, { deleteAssociatedData: false, status: 'disconnected' }],
    ['関連データも削除する切断', true, { deleteAssociatedData: true, deletedCredentials: 3, deletedLocations: 1 }],
  ])('%sは、誰が何の接続を切断したかを変更履歴に残す', async (_label, deleteAssociatedData, after) => {
    await seedInventory()

    await disconnect(deleteAssociatedData)

    expect((await history(target)).filter(({ action }) => action === 'integration.disconnect')).toEqual([{
      action: 'integration.disconnect',
      actorId: userId,
      before: { type: 'github', displayName: 'itest', status: 'active', config: { appId: '1' } },
      after,
    }])
  })

  it('切断済みの接続をもう一度切断しても、変更履歴は増えない', async () => {
    await disconnect(false)
    const before = await history(target)

    await disconnect(false)

    expect(await history(target)).toEqual(before)
  })

  it.each([
    ['データを保持する切断', false, 3],
    ['関連データも削除する切断', true, 1],
  ])('%sを同時に行っても、変更履歴は 1 件だけ残る', async (_label, deleteAssociatedData, succeeded) => {
    const results = await Promise.allSettled([1, 2, 3].map(() => disconnect(deleteAssociatedData)))

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(succeeded)
    for (const result of results) {
      if (result.status === 'rejected') expect(result.reason).toMatchObject({ code: 'NOT_FOUND' })
    }
    expect((await history(target)).map(({ action }) => action)).toEqual(['integration.create', 'integration.disconnect'])
  })

  it('変更履歴を残せなければ、作成も取り消しも切断もしない', async () => {
    const [row] = await db.select().from(integrations).where(eq(integrations.id, target))
    const ids = await integrationIds()

    await expect(connect(invalidActor)).rejects.toThrow()
    await expect(discardCreatedIntegration({ integrationId: target, organizationId, actor: invalidActor })).rejects.toThrow()
    await expect(disconnect(false, invalidActor)).rejects.toThrow()
    await expect(disconnect(true, invalidActor)).rejects.toThrow()
    expect(deleteCredential).not.toHaveBeenCalled()

    expect(await integrationIds()).toEqual(ids)
    expect(await db.select().from(integrations).where(eq(integrations.id, target))).toEqual([row])
  })

  it('データを保持する切断では、管理 Location だけが消え、検出データ・同期元・スキャン履歴は残る', async () => {
    await seedInventory()
    const before = await inventory()

    expect(await disconnect(false)).toMatchObject({ id: target, status: 'disconnected' })

    expect(await inventory()).toEqual({
      ...before,
      locations: before.locations.filter((name) => name !== 'managed-target'),
    })
    // 預かっていたキーの Credential は、通常の Credential として残る
    const managed = await db.select().from(identityCredentials).where(eq(identityCredentials.managedIntegrationId, target))
    expect(managed).toEqual([])
    const other = await db.select().from(integrations).where(eq(integrations.id, otherIntegration))
    expect(other).toMatchObject([{ status: 'active' }])
  })

  it('関連データも削除する切断では、この接続のスキャンが検出したものだけが消える', async () => {
    await seedInventory()

    await disconnect(true)

    const kept = ['installed-elsewhere', 'managed-by-other', 'manual-linked', 'manual-synced', 'scanned-by-other']
    expect(await inventory()).toEqual({
      // 残したものは、消える接続を同期元から外す
      credentials: {
        'installed-elsewhere': null,
        'managed-by-other': null,
        'manual-linked': null,
        'manual-synced': null,
        'scanned-by-other': otherIntegration,
      },
      locations: ['elsewhere'],
      admins: kept,
      notes: kept,
      links: ['installed-elsewhere → elsewhere', 'scanned-by-other → elsewhere'],
      scanLogs: ['other'],
    })
    const rows = await db.select().from(integrations).where(eq(integrations.organizationId, organizationId))
    expect(rows.map(({ id }) => id)).toEqual([otherIntegration])
  })

  it('Location を 1 件も検出していない接続でも、関連データごと削除できる', async () => {
    await addCredential('scanned-no-location', { enrichmentSource: 'scanner', sourceIntegrationId: target })

    await disconnect(true)

    expect((await inventory()).credentials).toEqual({})
  })

  it('途中で失敗したら、それまでに消したものもすべて元に戻る', async () => {
    await seedInventory()
    // 最後に行う integrations の削除を、別の組織に残ったスキャン履歴の FK で失敗させる
    const strayOrganizationId = createId()
    await db.insert(organizations).values({ id: strayOrganizationId, name: 'itest' })
    await addScanLog(target, strayOrganizationId)
    const before = await inventory()

    await expect(disconnect(true)).rejects.toThrow()

    expect(await inventory()).toEqual(before)
    // 接続が残るのに、認証情報だけを消さない
    expect(deleteCredential).not.toHaveBeenCalled()
  })

  it.each([
    ['データを保持する切断', false],
    ['関連データも削除する切断', true],
  ])('%sで認証情報を削除できなければ切断もせず、やり直せる', async (_label, deleteAssociatedData) => {
    await seedInventory()
    const before = [await inventory(), await history(target), await integrationIds()]
    deleteCredential.mockRejectedValueOnce(new Error('credentials DB down'))

    await expect(disconnect(deleteAssociatedData)).rejects.toThrow('credentials DB down')

    expect([await inventory(), await history(target), await integrationIds()]).toEqual(before)
    const [row] = await db.select().from(integrations).where(eq(integrations.id, target))
    expect(row).toMatchObject({ status: 'active' })

    await disconnect(deleteAssociatedData)
    expect(deleteCredential).toHaveBeenCalledTimes(2)
  })
})
