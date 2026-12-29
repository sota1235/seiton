import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import {
  addCredentialAdmin,
  addLocationAdmin,
  auditLogs,
  credentialAdmins,
  credentialKeyTypes,
  db,
  identityCredentials,
  identityLocations,
  linkLocationToCredential,
  locationAdmins,
  locationTypes,
  nhiLinks,
  organizations,
  removeCredentialAdmin,
  removeLocationAdmin,
  services,
  unlinkLocationFromCredential,
  updateCredential,
  updateManualLocation,
  users,
} from '../index'

/**
 * 変更履歴を記録できなかったら、変更そのものも残らないことを実 DB で確かめる。
 * 単体テストは DB をモックしているため、取り消されるかどうかを検査できない
 */

const organizationId = createId()
const userId = createId()
const newAdminId = createId()
const serviceId = createId()
const keyTypeId = createId()
const typeId = createId()

let credentialId: string
let linkedLocationId: string
let otherLocationId: string

const actor = { actorType: 'user', actorId: userId } as const
/** トークン ID のない api_token は、履歴を書く直前の検査で拒否される */
const invalidActor = { actorType: 'api_token', actorId: userId } as unknown as typeof actor

beforeAll(async () => {
  await db.insert(organizations).values({ id: organizationId, name: 'itest' })
  await db.insert(users).values([userId, newAdminId].map((id) => ({
    id, organizationId, email: `${id}@example.com`, name: 'itest', role: 'admin' as const,
  })))
  await db.insert(services).values({ id: serviceId, organizationId, name: 'Svc' })
  await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'API Key' })
  await db.insert(locationTypes).values({ id: typeId, serviceId, name: 'Repository' })
})

beforeEach(async () => {
  credentialId = createId()
  linkedLocationId = createId()
  otherLocationId = createId()
  await db.insert(identityCredentials).values({ id: credentialId, organizationId, serviceId, keyTypeId, purpose: 'before' })
  await db.insert(identityLocations).values([linkedLocationId, otherLocationId].map((id) => ({
    id, organizationId, serviceId, typeId, identifier: id, path: '',
  })))
  await db.insert(nhiLinks).values({ id: createId(), credentialId, locationId: linkedLocationId })
  await db.insert(credentialAdmins).values({ id: createId(), credentialId, userId })
  await db.insert(locationAdmins).values({ id: createId(), locationId: linkedLocationId, userId })
})

async function snapshot() {
  const [data, logs] = await Promise.all([
    Promise.all([
      db.select().from(identityCredentials).where(eq(identityCredentials.id, credentialId)),
      db.select().from(identityLocations).where(eq(identityLocations.id, linkedLocationId)),
      db.select().from(nhiLinks).where(eq(nhiLinks.credentialId, credentialId)),
      db.select().from(credentialAdmins).where(eq(credentialAdmins.credentialId, credentialId)),
      db.select().from(locationAdmins).where(eq(locationAdmins.locationId, linkedLocationId)),
    ]),
    db.select().from(auditLogs).where(eq(auditLogs.organizationId, organizationId)),
  ])
  return { data, logCount: logs.length }
}

describe('変更と変更履歴は、両方残るか、どちらも残らない', () => {
  it.each<[string, (by: typeof actor) => Promise<unknown>]>([
    ['Credential の更新', (by) => updateCredential({ actor: by, organizationId, credentialId, updates: { purpose: 'after' } })],
    ['Location の紐付け', (by) => linkLocationToCredential({ actor: by, organizationId, credentialId, locationId: otherLocationId })],
    ['Location の紐付けの解除', (by) => unlinkLocationFromCredential({ actor: by, organizationId, credentialId, locationId: linkedLocationId })],
    ['Location の更新', (by) => updateManualLocation({ actor: by, organizationId, locationId: linkedLocationId, updates: { note: 'after' } })],
    ['Credential の管理者の追加', (by) => addCredentialAdmin({ actor: by, organizationId, credentialId, userId: newAdminId })],
    ['Credential の管理者の削除', (by) => removeCredentialAdmin({ actor: by, organizationId, credentialId, userId })],
    ['Location の管理者の追加', (by) => addLocationAdmin({ actor: by, organizationId, locationId: linkedLocationId, userId: newAdminId })],
    ['Location の管理者の削除', (by) => removeLocationAdmin({ actor: by, organizationId, locationId: linkedLocationId, userId })],
  ])('%s', async (_label, run) => {
    const before = await snapshot()

    await expect(run(invalidActor)).rejects.toThrow()
    expect(await snapshot()).toEqual(before)

    await run(actor)
    const after = await snapshot()
    expect(after.data).not.toEqual(before.data)
    expect(after.logCount).toBe(before.logCount + 1)
  })
})
