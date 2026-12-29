import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import {
  auditLogs,
  credentialKeyTypes,
  db,
  declineInputRequest,
  identityCredentials,
  identityLocations,
  INPUT_REQUESTS_PER_HOUR,
  linkLocationToCredential,
  listInputRequests,
  locationTypes,
  organizations,
  sendInputRequest,
  services,
  unlinkLocationFromCredential,
  users,
} from '../index'

/** 送信に失敗したときの巻き戻しと、宛先の確認が要なので、実 DB で確かめる */

const slack = (actorId: string) => ({ actorType: 'slack_user', actorId }) as const

async function setupOrg() {
  const id = createId()
  const organizationId = createId()
  const [requester, alice, bob, removed] = [createId(), createId(), createId(), createId()]
  const [serviceId, keyTypeId, typeId, credentialId, locationId] = [
    createId(), createId(), createId(), createId(), createId(),
  ]
  await db.insert(organizations).values({ id: organizationId, name: 'itest' })
  await db.insert(users).values(
    [['依頼者', requester], ['アリス', alice], ['ボブ', bob], ['元メンバー', removed]].map(([name, userId]) => ({
      id: userId!,
      organizationId,
      name: name!,
      email: `${userId}@example.com`,
      removedAt: userId === removed ? new Date() : null,
    })),
  )
  await db.insert(services).values({ id: serviceId, organizationId, name: 'Svc' })
  await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'API Key' })
  await db.insert(locationTypes).values({ id: typeId, serviceId, name: 'Repository' })
  await db.insert(identityCredentials).values({ id: credentialId, organizationId, serviceId, keyTypeId })
  await db.insert(identityLocations).values({
    id: locationId, organizationId, serviceId, typeId, identifier: `KEY_${id}`, path: 'org/repo',
  })
  return { organizationId, requester, alice, bob, removed, credentialId, locationId }
}

const send = vi.fn<Parameters<typeof sendInputRequest>[0]['send']>()
let org: Awaited<ReturnType<typeof setupOrg>>
beforeEach(async () => {
  send.mockReset().mockResolvedValue(undefined)
  org = await setupOrg()
})

const request = (requestedTo: string, overrides: Partial<Parameters<typeof sendInputRequest>[0]> = {}) =>
  sendInputRequest({
    organizationId: org.organizationId,
    locationId: org.locationId,
    requestedTo,
    actor: { actorType: 'user', actorId: org.requester },
    send,
    ...overrides,
  })
const decline = (userId: string) =>
  declineInputRequest({ organizationId: org.organizationId, locationId: org.locationId, actor: slack(userId) })
const list = () => listInputRequests(org.organizationId)

describe('入力の依頼（実 DB）', () => {
  it('依頼を記録し、DM に載せる内容を渡す', async () => {
    await request(org.alice)
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ locationId: org.locationId, path: 'org/repo', serviceName: 'Svc', requesterName: '依頼者' }),
    )
    expect(await list()).toMatchObject([{ locationId: org.locationId, requestedToName: 'アリス', status: 'waiting' }])
  })

  it('DM を送れなければ、依頼も変更履歴も残さない', async () => {
    send.mockRejectedValue(new Error('Slack に送れない'))
    await expect(request(org.alice)).rejects.toThrow('Slack に送れない')
    expect(await list()).toEqual([])
    expect(await db.select().from(auditLogs).where(eq(auditLogs.organizationId, org.organizationId))).toEqual([])
  })

  it('転送できるのは今の宛先だけで、「わからない」は最初に依頼した人に知らせる', async () => {
    await request(org.alice)
    const forward = (from: string, to: string) => request(to, { actor: slack(from), isForward: true })
    await expect(forward(org.bob, org.bob)).rejects.toMatchObject({ code: 'REQUEST_NOT_CURRENT' })

    await forward(org.alice, org.bob)
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ requesterName: 'アリス' }))
    expect(await list()).toMatchObject([{ requestedToName: 'ボブ', status: 'waiting' }])

    // 転送した人の手元に残った DM からは操作できない
    await expect(decline(org.alice)).rejects.toMatchObject({ code: 'REQUEST_NOT_CURRENT' })
    await expect(forward(org.alice, org.alice)).rejects.toMatchObject({ code: 'REQUEST_NOT_CURRENT' })

    expect(await decline(org.bob)).toMatchObject({
      declinedByName: 'ボブ',
      requesterEmail: `${org.requester}@example.com`,
    })
    expect(await list()).toMatchObject([{ requestedToName: 'ボブ', status: 'declined' }])
    // 続けて押しても、依頼した人に何度も知らせない
    await expect(decline(org.bob)).rejects.toMatchObject({ code: 'REQUEST_NOT_CURRENT' })
  })

  it('依頼した人が組織から外れていれば、知らせる相手を返さない', async () => {
    await request(org.alice)
    await db.update(users).set({ removedAt: new Date() }).where(eq(users.id, org.requester))
    expect(await decline(org.alice)).toMatchObject({ requesterEmail: null })
  })

  it('ほかの組織の Location や人、組織から外れた人、アーカイブ済みの Location には依頼できない', async () => {
    const other = await setupOrg()
    await expect(request(org.alice, { locationId: other.locationId })).rejects.toMatchObject({ code: 'LOCATION_NOT_FOUND' })
    await expect(request(other.alice)).rejects.toMatchObject({ code: 'TARGET_NOT_A_MEMBER' })
    await expect(request(org.removed)).rejects.toMatchObject({ code: 'TARGET_NOT_A_MEMBER' })
    await db.update(identityLocations).set({ archivedAt: new Date() }).where(eq(identityLocations.id, org.locationId))
    await expect(request(org.alice)).rejects.toMatchObject({ code: 'LOCATION_NOT_FOUND' })
    expect(send).not.toHaveBeenCalled()
    expect(await listInputRequests(other.organizationId)).toEqual([])
  })

  it('紐付くと一覧から消えて依頼できなくなり、紐付けを外しても前の依頼は戻らない', async () => {
    await request(org.alice)
    const link = {
      organizationId: org.organizationId,
      credentialId: org.credentialId,
      locationId: org.locationId,
      actor: { actorType: 'user', actorId: org.requester } as const,
    }
    await linkLocationToCredential(link)
    expect(await list()).toEqual([])
    await expect(request(org.bob)).rejects.toMatchObject({ code: 'ALREADY_LINKED' })
    await expect(decline(org.alice)).rejects.toMatchObject({ code: 'ALREADY_LINKED' })

    await unlinkLocationFromCredential(link)
    expect(await list()).toEqual([])
  })

  it('1 人が 1 時間に送れる数を超えると断り、ほかの人の依頼と 1 時間より前の依頼は数えない', async () => {
    const sent = (actorId: string, count: number, minutesAgo: number) =>
      db.insert(auditLogs).values(
        Array.from({ length: count }, () => ({
          id: createId(),
          organizationId: org.organizationId,
          actorType: 'user',
          actorId,
          action: 'input_request.send',
          resourceType: 'identity_location',
          resourceId: createId(),
          createdAt: new Date(Date.now() - minutesAgo * 60_000),
        })),
      )
    await sent(org.requester, INPUT_REQUESTS_PER_HOUR - 1, 50)
    await sent(org.requester, 5, 70)
    await sent(org.bob, INPUT_REQUESTS_PER_HOUR, 10)

    await request(org.alice)
    await expect(request(org.alice)).rejects.toMatchObject({ code: 'TOO_MANY_REQUESTS' })
    expect(send).toHaveBeenCalledTimes(1)

    // 転送も、転送した人の数に含める
    await sent(org.alice, INPUT_REQUESTS_PER_HOUR, 10)
    await expect(request(org.bob, { actor: slack(org.alice), isForward: true })).rejects.toMatchObject({
      code: 'TOO_MANY_REQUESTS',
    })
  })

  it('依頼と「わからない」を、Location の変更履歴に残す', async () => {
    await request(org.alice)
    await decline(org.alice)
    const logs = await db
      .select({ action: auditLogs.action, actorType: auditLogs.actorType, actorId: auditLogs.actorId })
      .from(auditLogs)
      .where(and(eq(auditLogs.organizationId, org.organizationId), eq(auditLogs.resourceId, org.locationId)))
    expect(logs).toEqual(
      expect.arrayContaining([
        { action: 'input_request.send', actorType: 'user', actorId: org.requester },
        { action: 'input_request.decline', actorType: 'slack_user', actorId: org.alice },
      ]),
    )
  })
})
