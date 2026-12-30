import { beforeAll, describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import {
  countArchivedButPresentTasks,
  countDeadKeyDeployedTasks,
  countExpiredTasks,
  countExpiringSoonTasks,
  countIntegrationDisconnectedTasks,
  countIssuerDeadTasks,
  countIssuerMissingTasks,
  countLinksAllDeadTasks,
  countNoteUnattachedTasks,
  countRevokePendingTasks,
  countRotationDueTasks,
  countUnlinkedTasks,
  credentialAdmins,
  credentialKeyTypes,
  db,
  getArchivedButPresentTasks,
  getDeadKeyDeployedTasks,
  getExpiredTasks,
  getExpiringSoonTasks,
  getIntegrationDisconnectedTasks,
  getIssuerDeadTasks,
  getIssuerMissingTasks,
  getLinksAllDeadTasks,
  getNoteUnattachedTasks,
  getRevokePendingTasks,
  getRotationDueTasks,
  getUnlinkedTasks,
  identityCredentials,
  identityLocations,
  integrations,
  locationAdmins,
  locationTypes,
  nhiLinks,
  organizations,
  services,
  teamMembers,
  teams,
  users,
  type TaskItem,
} from '../index'

/** 種別ごとの一覧を DB 側で区切って取得できること（重複・欠落がなく、件数と一致する）を確かめる */

const DAY_MS = 24 * 60 * 60 * 1000
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY_MS)
const COPIES = 4
// 時刻が同じ行だけで並べ、id で順序が決まることも確かめる
const CREATED_AT = daysFromNow(-100)

async function setupOrg() {
  const organizationId = createId()
  const id = {
    user: createId(), other: createId(), team: createId(), service: createId(), keyType: createId(),
    locationType: createId(), connected: createId(), disconnected: createId(),
  }
  await db.insert(organizations).values({ id: organizationId, name: 'itest' })
  await db.insert(users).values([id.user, id.other].map((userId) => ({
    id: userId, organizationId, email: `${userId}@example.com`, name: 'itest',
  })))
  await db.insert(teams).values({ id: id.team, organizationId, name: 'Team' })
  await db.insert(teamMembers).values({ id: createId(), teamId: id.team, userId: id.user })
  await db.insert(services).values({ id: id.service, organizationId, name: 'Svc' })
  await db.insert(credentialKeyTypes).values({ id: id.keyType, serviceId: id.service, name: 'API Key' })
  await db.insert(locationTypes).values({ id: id.locationType, serviceId: id.service, name: 'Repository' })
  await db.insert(integrations).values([
    { id: id.connected, organizationId, type: 'github', displayName: 'on', config: {} },
    { id: id.disconnected, organizationId, type: 'github', displayName: 'off', config: {}, status: 'disconnected' },
  ])

  // 自分が管理者かつ自分のチームのもの・管理者だけ・チームだけ・どちらでもないものを 1 件ずつ作る
  const owners = [
    { admin: true, team: true }, { admin: true, team: false }, { admin: false, team: true }, { admin: false, team: false },
  ]
  const addCredentials = async (values: Partial<typeof identityCredentials.$inferInsert>) => {
    const rows = owners.map((owner) => ({ ...owner, id: createId() }))
    await db.insert(identityCredentials).values(rows.map((row) => ({
      organizationId, serviceId: id.service, keyTypeId: id.keyType, createdAt: CREATED_AT, ...values,
      id: row.id, ownerTeamId: row.team ? id.team : null,
    })))
    await db.insert(credentialAdmins).values(rows.map((row) => ({
      id: createId(), credentialId: row.id, userId: row.admin ? id.user : id.other,
    })))
    return rows.map((row) => row.id)
  }
  const addLocations = async (values: Partial<typeof identityLocations.$inferInsert>) => {
    const rows = owners.map((owner) => ({ ...owner, id: createId() }))
    await db.insert(identityLocations).values(rows.map((row) => ({
      organizationId, serviceId: id.service, typeId: id.locationType, path: '', firstDetectedAt: CREATED_AT, ...values,
      id: row.id, identifier: row.id, ownerTeamId: row.team ? id.team : null,
    })))
    await db.insert(locationAdmins).values(rows.map((row) => ({
      id: createId(), locationId: row.id, userId: row.admin ? id.user : id.other,
    })))
    return rows.map((row) => row.id)
  }
  const link = (credentialIds: string[], locationIds: string[]) =>
    db.insert(nhiLinks).values(credentialIds.map((credentialId, i) => ({
      id: createId(), credentialId, locationId: locationIds[i]!,
    })))

  await addLocations({})
  await addLocations({ integrationId: id.disconnected })
  await addCredentials({ sourceIntegrationId: id.disconnected })
  await addCredentials({ issuerExpiresAt: daysFromNow(-1) })
  await addCredentials({ rotationPeriodDays: 30 })
  await addCredentials({ issuerExpiresAt: daysFromNow(5) })
  await addCredentials({ plannedAction: 'revoke' })
  await addCredentials({ issuerMissingSince: CREATED_AT })
  await addCredentials({ status: 'archived', sourceIntegrationId: id.connected, issuerSyncedAt: CREATED_AT })
  await link(await addCredentials({ issuerStatus: 'revoked' }), await addLocations({}))
  await link(await addCredentials({}), await addLocations({ archivedAt: CREATED_AT }))
  return { organizationId, userId: id.user, addCredentials, addLocations }
}

const TASKS = [
  ['unlinked', getUnlinkedTasks, countUnlinkedTasks, COPIES * 2],
  ['expired', getExpiredTasks, countExpiredTasks, COPIES],
  ['rotation_due', getRotationDueTasks, countRotationDueTasks, COPIES],
  ['expiring_soon', getExpiringSoonTasks, countExpiringSoonTasks, COPIES],
  ['note_unattached', getNoteUnattachedTasks, countNoteUnattachedTasks, COPIES * 8],
  ['revoke_pending', getRevokePendingTasks, countRevokePendingTasks, COPIES],
  ['issuer_dead', getIssuerDeadTasks, countIssuerDeadTasks, COPIES],
  ['issuer_missing', getIssuerMissingTasks, countIssuerMissingTasks, COPIES],
  ['links_all_dead', getLinksAllDeadTasks, countLinksAllDeadTasks, COPIES],
  ['dead_key_deployed', getDeadKeyDeployedTasks, countDeadKeyDeployedTasks, COPIES],
  // Location と Credential の両方が対象になる
  ['integration_disconnected', getIntegrationDisconnectedTasks, countIntegrationDisconnectedTasks, COPIES * 2],
  ['archived_but_present', getArchivedButPresentTasks, countArchivedButPresentTasks, COPIES],
] as const

const idOf = (task: TaskItem) => {
  if ('entityId' in task) return task.entityId
  if ('locationId' in task) return task.locationId
  return 'credentialId' in task ? task.credentialId : ''
}

describe('タスクの一覧の取得（実 DB）', () => {
  let org: Awaited<ReturnType<typeof setupOrg>>

  beforeAll(async () => {
    org = await setupOrg()
    // ほかの組織の同じデータが混ざらないことも、件数で確かめる
    await setupOrg()
  })

  it.each(TASKS)('%s は、件数どおりに、区切って取っても重複も欠落もない', async (_type, get, count, total) => {
    const all = (await get(org.organizationId)).map(idOf)
    expect(new Set(all).size).toBe(total)
    expect(await count(org.organizationId)).toBe(total)

    const limit = 3
    const pages: string[][] = []
    for (let offset = 0; offset < total; offset += limit) {
      pages.push((await get(org.organizationId, undefined, { limit, offset })).map(idOf))
    }
    expect(pages.flat()).toEqual(all)
    expect(pages[0]).toHaveLength(limit)
    expect(await get(org.organizationId, undefined, { limit, offset: total })).toEqual([])
  })

  it.each(TASKS)('%s は、自分かチームが管理するものだけに絞り、両方に当てはまるものも 1 件と数える', async (_type, get, count, total) => {
    const mine = (total / COPIES) * 3
    const all = (await get(org.organizationId, org.userId)).map(idOf)
    expect(new Set(all).size).toBe(mine)
    expect(all).toHaveLength(mine)
    expect(await count(org.organizationId, org.userId)).toBe(mine)
    expect((await get(org.organizationId, org.userId, { limit: 2, offset: 1 })).map(idOf)).toEqual(all.slice(1, 3))
  })

  it('新しく登録されたものから並べ、期限が近いものは、2 つの期限のうち早いほうの順に並べる', async () => {
    const own = await setupOrg()
    const descending = (ids: string[]) => [...ids].sort().reverse()
    const credentials = await own.addCredentials({ createdAt: daysFromNow(0) })
    const newestCredentials = (await getNoteUnattachedTasks(own.organizationId)).map(idOf)
    expect(newestCredentials).toEqual([
      ...descending(credentials), ...descending(newestCredentials.filter((id) => !credentials.includes(id))),
    ])
    const locations = await own.addLocations({ firstDetectedAt: daysFromNow(0) })
    const newestLocations = (await getUnlinkedTasks(own.organizationId)).map(idOf)
    expect(newestLocations).toEqual([
      ...descending(locations), ...descending(newestLocations.filter((id) => !locations.includes(id))),
    ])

    // 有効期限は 20 日後だが、ローテーションの期日は 2 日後
    const soonest = await own.addCredentials({
      issuerExpiresAt: daysFromNow(20), rotationPeriodDays: 90, lastRotatedAt: daysFromNow(-88),
    })
    const latest = await own.addCredentials({ issuerExpiresAt: daysFromNow(10) })
    const ordered = (await getExpiringSoonTasks(own.organizationId)).map(idOf)
    expect(ordered.slice(0, COPIES).sort()).toEqual([...soonest].sort())
    expect(ordered.slice(-COPIES).sort()).toEqual([...latest].sort())
  })

  it('切断済み連携由来の Location は、名前があれば名前で示し、識別子を別に返す', async () => {
    const own = await setupOrg()
    const isLocation = (task: { entity: string }) => task.entity === 'location'
    const unnamed = (await getIntegrationDisconnectedTasks(own.organizationId)).filter(isLocation)
    expect(unnamed[0]).toMatchObject({ displayName: unnamed[0]!.entityId, identifier: null })

    await db.update(identityLocations).set({ name: '本番用' }).where(eq(identityLocations.organizationId, own.organizationId))
    const named = (await getIntegrationDisconnectedTasks(own.organizationId)).filter(isLocation)
    expect(named[0]).toMatchObject({ displayName: '本番用', identifier: named[0]!.entityId })
  })
})
