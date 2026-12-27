import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import {
  auditLogs,
  credentialKeyTypes,
  db,
  findCredentialDeadlines,
  getSlackNotificationChannel,
  identityCredentials,
  listSlackNotificationTargets,
  organizations,
  services,
  updateSlackNotificationChannel,
} from '@seiton/db'

const DAY_MS = 24 * 60 * 60 * 1000
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY_MS)

async function createFixture() {
  const organizationId = createId()
  const serviceId = createId()
  const keyTypeId = createId()
  await db.insert(organizations).values({
    id: organizationId,
    name: `itest-org-${organizationId}`,
    domain: `itest-${organizationId}.example.com`,
  })
  await db.insert(services).values({ id: serviceId, organizationId, name: `itest-svc-${serviceId}` })
  await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'API Key' })
  const add = async (name: string, values: Partial<typeof identityCredentials.$inferInsert>) => {
    await db.insert(identityCredentials).values({ id: createId(), organizationId, serviceId, keyTypeId, name, ...values })
  }
  return { organizationId, add }
}

describe('findCredentialDeadlines（実 DB）', () => {
  let result: Awaited<ReturnType<typeof findCredentialDeadlines>>

  beforeAll(async () => {
    const { organizationId, add } = await createFixture()
    const other = await createFixture()
    await other.add('other-org', { issuerExpiresAt: daysFromNow(-1) })

    await add('expired', { issuerExpiresAt: daysFromNow(-1) })
    await add('expired-missing', { issuerExpiresAt: daysFromNow(-1), issuerMissingSince: new Date() })
    await add('expired-archived', { issuerExpiresAt: daysFromNow(-1), status: 'archived' })
    await add('rotation-overdue', { rotationPeriodDays: 90, lastRotatedAt: daysFromNow(-91) })
    await add('expiry-29', { issuerExpiresAt: daysFromNow(29) })
    await add('expiry-31', { issuerExpiresAt: daysFromNow(31) })
    await add('expiry-planned', { issuerExpiresAt: daysFromNow(5), plannedAction: 'revoke' })
    await add('expiry-dead', { issuerExpiresAt: daysFromNow(5), issuerStatus: 'inactive' })
    await add('rotation-20', { rotationPeriodDays: 90, lastRotatedAt: daysFromNow(-70) })
    await add('rotation-short', { rotationPeriodDays: 14, lastRotatedAt: daysFromNow(-1) })
    await add('both', { rotationPeriodDays: 90, lastRotatedAt: daysFromNow(-65), issuerExpiresAt: daysFromNow(3) })
    await add('no-deadline', {})

    result = await findCredentialDeadlines(organizationId, 2)
  })

  it('有効期限切れは、発行元で消失・アーカイブ済み・他の組織のものを含めない', () => {
    expect(result.expired.items.map((item) => item.name)).toEqual(['expired'])
    expect(result.expired.total).toBe(1)
  })

  it('ローテーションの期日を過ぎたものを返す', () => {
    expect(result.rotationDue.items.map((item) => item.name)).toEqual(['rotation-overdue'])
  })

  it('期限が近いものを早い順に limit 件まで返し、件数は全体を数える', () => {
    expect(result.expiringSoon.items.map((item) => item.name)).toEqual(['both', 'rotation-20'])
    expect(result.expiringSoon.total).toBe(3)
    // 両方近いときは、早いほうの期限を使う
    expect(result.expiringSoon.items[0]!.deadline).toBeInstanceOf(Date)
    expect(Math.round((result.expiringSoon.items[0]!.deadline.getTime() - Date.now()) / DAY_MS)).toBe(3)
  })
})

describe('Slack 通知のチャンネル（実 DB）', () => {
  let organizationId: string
  const actor = { actorType: 'user', actorId: 'user-1' } as const
  const auditCount = async () =>
    (
      await db
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.organizationId, organizationId), eq(auditLogs.resourceType, 'organization')))
    ).length

  beforeAll(async () => {
    organizationId = (await createFixture()).organizationId
  })
  afterAll(async () => {
    await db.update(organizations).set({ slackNotificationChannelId: null }).where(eq(organizations.id, organizationId))
  })

  it('設定した組織だけが通知先になり、変更のたびに監査ログが残る', async () => {
    const isTarget = async () =>
      (await listSlackNotificationTargets()).some((target) => target.organizationId === organizationId)
    expect(await isTarget()).toBe(false)

    await updateSlackNotificationChannel({ actor, organizationId, channelId: 'C0123456789' })
    expect(await getSlackNotificationChannel(organizationId)).toBe('C0123456789')
    expect(await isTarget()).toBe(true)
    expect(await auditCount()).toBe(1)

    // 同じ値なら何もしない
    await updateSlackNotificationChannel({ actor, organizationId, channelId: 'C0123456789' })
    expect(await auditCount()).toBe(1)

    await updateSlackNotificationChannel({ actor, organizationId, channelId: null })
    expect(await isTarget()).toBe(false)
    expect(await auditCount()).toBe(2)
  })
})
