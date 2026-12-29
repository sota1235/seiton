import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import {
  addTeamMember,
  addTeamSlackChannel,
  assertTeamSlackChannelAddable,
  auditLogs,
  credentialAdmins,
  credentialKeyTypes,
  createTeam,
  db,
  deleteTeam,
  findCredentialDeadlines,
  getSlackNotificationChannel,
  getTeamSlackChannels,
  identityCredentials,
  listDeadlineDmRecipients,
  listSlackNotificationTargets,
  noteAdmins,
  noteCredentials,
  notes,
  organizations,
  removeTeamSlackChannel,
  services,
  teamSlackChannels,
  TEAM_SLACK_CHANNEL_MAX,
  updateDeadlineDm,
  updateSlackNotificationChannel,
  users,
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
  })
  await db.insert(services).values({ id: serviceId, organizationId, name: `itest-svc-${serviceId}` })
  await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'API Key' })
  const add = async (name: string, values: Partial<typeof identityCredentials.$inferInsert>) => {
    const id = createId()
    await db.insert(identityCredentials).values({ id, organizationId, serviceId, keyTypeId, name, ...values })
    return id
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

    result = await findCredentialDeadlines(organizationId, { kind: 'unrouted', routedTeamIds: [] }, 2)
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

describe('チームの通知チャンネル（実 DB）', () => {
  const adminActor = { actorType: 'user', actorId: 'admin-1' } as const

  async function createTeamFixture() {
    const fixture = await createFixture()
    const { organizationId } = fixture
    const team = async (name: string) =>
      (await createTeam({ actor: adminActor, organizationId, name }))!.id
    const user = async () => {
      const id = createId()
      await db.insert(users).values({ id, organizationId, email: `${id}@example.com`, name: 'member' })
      return id
    }
    const addChannel = (teamId: string, channelId: string) =>
      addTeamSlackChannel({ actor: adminActor, organizationId, role: 'admin', teamId, channelId })
    return { ...fixture, team, user, addChannel }
  }

  it('チームが管理するものはチームへ、残りは組織のチャンネルへ振り分ける', async () => {
    const { organizationId, add, team, addChannel } = await createTeamFixture()
    const [routed, other, silent] = [await team('routed'), await team('other'), await team('silent')]
    await addChannel(routed, 'C1')
    await addChannel(other, 'C2')
    await addChannel(other, 'C3')
    const expired = { issuerExpiresAt: daysFromNow(-1) }
    const addNote = async (credentialId: string, ownerTeamId: string, status = 'active') => {
      const id = createId()
      await db.insert(notes).values({ id, organizationId, title: `note-${id}`, ownerTeamId, status })
      await db.insert(noteCredentials).values({ id: createId(), noteId: id, credentialId })
    }

    await add('own', { ...expired, ownerTeamId: routed })
    await add('no-team', expired)
    await add('team-without-channel', { ...expired, ownerTeamId: silent })
    await addNote(await add('via-note', expired), routed)
    await addNote(await add('via-archived-note', expired), routed, 'archived')
    // Credential 自身のチームが、ノートのチームより優先される
    await addNote(await add('own-over-note', { ...expired, ownerTeamId: other }), routed)

    // チームの違うノートに入っていれば、それぞれのチームに送る
    const shared = await add('via-two-notes', expired)
    await addNote(shared, routed)
    await addNote(shared, other)

    const names = async (scope: Parameters<typeof findCredentialDeadlines>[1]) =>
      (await findCredentialDeadlines(organizationId, scope, 10)).expired.items.map((item) => item.name).sort()
    expect(await names({ kind: 'team', teamId: routed })).toEqual(['own', 'via-note', 'via-two-notes'])
    expect(await names({ kind: 'team', teamId: other })).toEqual(['own-over-note', 'via-two-notes'])
    expect(await names({ kind: 'unrouted', routedTeamIds: [routed, other] })).toEqual(['no-team', 'team-without-channel', 'via-archived-note'])

    const targets = (await listSlackNotificationTargets()).filter((target) => target.organizationId === organizationId)
    expect(targets.map((target) => [target.team?.name, target.channelIds]).sort()).toEqual([
      ['other', ['C2', 'C3']],
      ['routed', ['C1']],
    ])
  })

  it('変更できるのは、admin とそのチームのメンバーだけ', async () => {
    const { organizationId, team, user } = await createTeamFixture()
    const [teamId, otherTeamId, userId] = [await team('mine'), await team('other'), await user()]
    await addTeamMember({ actor: adminActor, organizationId, teamId, userId })
    const params = { actor: { actorType: 'user', actorId: userId } as const, organizationId, role: 'member' as const, channelId: 'C1' }

    await addTeamSlackChannel({ ...params, teamId })
    expect(await getTeamSlackChannels({ teamId, organizationId, userId, role: 'member' })).toEqual({ channelIds: ['C1'], canManage: true })
    await removeTeamSlackChannel({ ...params, teamId })
    expect((await getTeamSlackChannels({ teamId, organizationId, userId, role: 'member' })).channelIds).toEqual([])

    await expect(addTeamSlackChannel({ ...params, teamId: otherTeamId })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(removeTeamSlackChannel({ ...params, teamId: otherTeamId })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect((await getTeamSlackChannels({ teamId: otherTeamId, organizationId, userId, role: 'member' })).canManage).toBe(false)
    // 他の組織のチームは、admin でも見つからない扱いにする
    await expect(
      addTeamSlackChannel({ ...params, teamId, role: 'admin', organizationId: 'other-org' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('重複と上限を超える追加を拒否し、チームを消すとチャンネルも消える', async () => {
    const { organizationId, team, addChannel } = await createTeamFixture()
    const teamId = await team('full')
    for (let i = 0; i < TEAM_SLACK_CHANNEL_MAX; i++) await addChannel(teamId, `C${i}`)

    const requester = { teamId, organizationId, userId: 'admin-1', role: 'admin' as const }
    await expect(assertTeamSlackChannelAddable(requester, 'C0')).rejects.toMatchObject({ code: 'DUPLICATE_CHANNEL' })
    await expect(assertTeamSlackChannelAddable(requester, 'C99')).rejects.toMatchObject({ code: 'TOO_MANY_CHANNELS' })
    await expect(addChannel(teamId, 'C0')).rejects.toMatchObject({ code: 'DUPLICATE_CHANNEL' })
    await expect(addChannel(teamId, 'C99')).rejects.toMatchObject({ code: 'TOO_MANY_CHANNELS' })

    await deleteTeam({ actor: adminActor, organizationId, teamId })
    expect(await db.select().from(teamSlackChannels).where(eq(teamSlackChannels.teamId, teamId))).toEqual([])
  })
})

describe('管理者への DM（実 DB）', () => {
  async function createDmFixture() {
    const fixture = await createFixture()
    const { organizationId, add } = fixture
    const user = async (values: Partial<typeof users.$inferInsert> = {}) => {
      const id = createId()
      await db.insert(users).values({ id, organizationId, email: `${id}@example.com`, name: 'member', ...values })
      return id
    }
    const addWithAdmin = async (name: string, userId: string, values: Parameters<typeof add>[1]) => {
      const credentialId = await add(name, values)
      await db.insert(credentialAdmins).values({ id: createId(), credentialId, userId })
      return credentialId
    }
    const addNote = async (credentialId: string, userId: string, status = 'active') => {
      const noteId = createId()
      await db.insert(notes).values({ id: noteId, organizationId, title: `note-${noteId}`, status })
      await db.insert(noteCredentials).values({ id: createId(), noteId, credentialId })
      await db.insert(noteAdmins).values({ id: createId(), noteId, userId })
    }
    return { ...fixture, user, addWithAdmin, addNote }
  }
  const names = async (...args: Parameters<typeof findCredentialDeadlines>) => {
    const { expired, rotationDue, expiringSoon } = await findCredentialDeadlines(...args)
    return [expired, rotationDue, expiringSoon].map((group) => group.items.map((item) => item.name).sort())
  }
  const setEnabled = (organizationId: string, enabled: boolean) =>
    updateDeadlineDm({ actor: { actorType: 'user', actorId: 'admin-1' }, organizationId, enabled })

  it('自分が管理者のものと、管理するノートに入っているものだけを対象にする', async () => {
    const { organizationId, add, user, addWithAdmin, addNote } = await createDmFixture()
    const [me, someone] = [await user(), await user()]
    const expired = { issuerExpiresAt: daysFromNow(-1) }
    await addNote(await addWithAdmin('mine', me, expired), me)
    await addWithAdmin('others', someone, expired)
    await add('nobody', expired)
    await addNote(await add('via-note', expired), me)
    await addNote(await add('via-archived-note', expired), me, 'archived')

    const scope = { kind: 'user', userId: me } as const
    expect(await names(organizationId, scope, 10)).toEqual([['mine', 'via-note'], [], []])
    // 管理者の行が残っていても、ほかの組織からは見えない
    expect(await names((await createFixture()).organizationId, scope, 10)).toEqual([[], [], []])
  })

  it('期間を渡すと、過ぎたものも近いものも、期限がその期間のものだけになる', async () => {
    const { organizationId, user, addWithAdmin } = await createDmFixture()
    const me = await user()
    const hours = (n: number) => daysFromNow(n / 24)
    const rotatesAt = (at: Date) => ({ rotationPeriodDays: 90, lastRotatedAt: new Date(at.getTime() - 90 * DAY_MS) })
    const period = { from: hours(-3), to: hours(3) }
    await addWithAdmin('expired-in', me, { issuerExpiresAt: hours(-1) })
    await addWithAdmin('expired-at-from', me, { issuerExpiresAt: period.from })
    await addWithAdmin('expired-before', me, { issuerExpiresAt: hours(-4) })
    await addWithAdmin('rotation-in', me, rotatesAt(hours(-1)))
    await addWithAdmin('rotation-before', me, rotatesAt(hours(-4)))
    await addWithAdmin('soon-in', me, { issuerExpiresAt: hours(1) })
    await addWithAdmin('soon-at-to', me, { issuerExpiresAt: period.to })

    const scope = { kind: 'user', userId: me } as const
    expect(await names(organizationId, scope, 10, period)).toEqual([
      ['expired-at-from', 'expired-in'],
      ['rotation-in'],
      ['soon-in'],
    ])
    expect((await findCredentialDeadlines(organizationId, scope, 10, period)).expired.total).toBe(2)
  })

  it('有効にした組織の、在籍中の管理者だけに 1 回ずつ送る', async () => {
    const { organizationId, add, user, addWithAdmin, addNote } = await createDmFixture()
    const [both, noteOnly, removed] = [await user(), await user(), await user({ removedAt: new Date() })]
    await user()
    await addNote(await addWithAdmin('a', both, {}), both)
    await addNote(await add('b', {}), noteOnly)
    await addWithAdmin('c', removed, {})
    const recipients = async () =>
      (await listDeadlineDmRecipients()).filter((row) => row.organizationId === organizationId).map((row) => row.userId).sort()

    // 既定では送らない
    expect(await recipients()).toEqual([])
    await setEnabled(organizationId, true)
    await setEnabled(organizationId, true)
    expect(await recipients()).toEqual([both, noteOnly].sort())
    await setEnabled(organizationId, false)
    expect(await recipients()).toEqual([])

    const logs = await db
      .select({ after: auditLogs.after })
      .from(auditLogs)
      .where(and(eq(auditLogs.organizationId, organizationId), eq(auditLogs.action, 'organization.deadline_dm_update')))
    expect(logs).toHaveLength(2)
  })
})
