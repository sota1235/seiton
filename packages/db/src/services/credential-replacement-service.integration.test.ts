import { beforeEach, describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { and, eq, inArray } from 'drizzle-orm'
import {
  auditLogs,
  credentialAdmins,
  credentialKeyTypes,
  db,
  getCredentialReplacements,
  getReplacementPreview,
  getRotationDueTasks,
  identityCredentials,
  identityLocations,
  integrations,
  locationTypes,
  nhiLinks,
  noteAdmins,
  noteCredentials,
  notes,
  organizations,
  replaceCredential,
  services,
  teams,
  undoCredentialReplacement,
  users,
  type ReplacementInherit,
} from '../index'

const INHERIT_ALL: ReplacementInherit = { locations: true, owners: true, purpose: true, sensitivity: true, notes: true }
const INHERIT_NONE: ReplacementInherit = {
  locations: false, owners: false, purpose: false, sensitivity: false, notes: false,
}
const DAY_MS = 24 * 60 * 60 * 1000

/** 古いキー（引き継ぐものがすべてそろっている）と、値の違う新しいキーを作る */
async function setup() {
  const organizationId = createId()
  const id = {
    member: createId(), owner: createId(), removed: createId(), team: createId(), service: createId(), keyType: createId(),
    otherKeyType: createId(), locationType: createId(), old: createId(), next: createId(),
    shared: createId(), only: createId(), archived: createId(), ownNote: createId(), othersNote: createId(),
  }
  await db.insert(organizations).values({ id: organizationId, name: 'itest' })
  await db.insert(users).values(
    [id.member, id.owner, id.removed].map((userId) => ({
      id: userId,
      organizationId,
      email: `${userId}@example.com`,
      name: userId,
      removedAt: userId === id.removed ? new Date() : null,
    })),
  )
  await db.insert(teams).values({ id: id.team, organizationId, name: 'Platform' })
  await db.insert(services).values({ id: id.service, organizationId, name: 'Svc' })
  await db.insert(credentialKeyTypes).values([
    { id: id.keyType, serviceId: id.service, name: 'API Key' },
    { id: id.otherKeyType, serviceId: id.service, name: 'Token' },
  ])
  await db.insert(locationTypes).values({ id: id.locationType, serviceId: id.service, name: 'Repository' })
  const base = { organizationId, serviceId: id.service, keyTypeId: id.keyType }
  await db.insert(identityCredentials).values([
    {
      ...base, id: id.old, name: '古いキー', purpose: 'デプロイ', sensitivityLevel: 'high', rotationPeriodDays: 30,
      ownerTeamId: id.team, createdAt: new Date(Date.now() - 100 * DAY_MS),
    },
    { ...base, id: id.next, name: '新しいキー', purpose: '検証' },
  ])
  const location = { organizationId, serviceId: id.service, typeId: id.locationType, path: '' }
  await db.insert(identityLocations).values([
    { ...location, id: id.shared, identifier: 'shared' },
    { ...location, id: id.only, identifier: 'only' },
    { ...location, id: id.archived, identifier: 'archived', archivedAt: new Date() },
  ])
  const link = (credentialId: string, locationId: string) => ({ id: createId(), credentialId, locationId })
  await db.insert(nhiLinks).values([
    link(id.old, id.shared), link(id.old, id.only), link(id.old, id.archived), link(id.next, id.shared),
  ])
  await db.insert(credentialAdmins).values([
    { id: createId(), credentialId: id.old, userId: id.owner },
    { id: createId(), credentialId: id.old, userId: id.removed },
    { id: createId(), credentialId: id.next, userId: id.member },
  ])
  await db.insert(notes).values([
    { id: id.ownNote, organizationId, title: '自分のノート' },
    { id: id.othersNote, organizationId, title: 'ほかの人のノート' },
  ])
  await db.insert(noteAdmins).values({ id: createId(), noteId: id.ownNote, userId: id.member })
  await db.insert(noteCredentials).values(
    [id.ownNote, id.othersNote].map((noteId) => ({ id: createId(), noteId, credentialId: id.old })),
  )

  const requester = { userId: id.member, role: 'member' as const }
  const actor = { actorType: 'user' as const, actorId: id.member }
  const common = { organizationId, actor, credentialId: id.old }
  return {
    organizationId, id, requester, actor,
    find: async (credentialId: string) =>
      (await db.select().from(identityCredentials).where(eq(identityCredentials.id, credentialId)))[0]!,
    replace: (overrides: Partial<Parameters<typeof replaceCredential>[0]> = {}) =>
      replaceCredential({
        ...common, successor: { id: id.next }, inherit: INHERIT_ALL, planRevoke: true, requester, ...overrides,
      }),
    undo: () => undoCredentialReplacement(common),
    locationIds: async (credentialId: string) =>
      (await db.select().from(nhiLinks).where(eq(nhiLinks.credentialId, credentialId))).map((row) => row.locationId).sort(),
    adminIds: async (credentialId: string) =>
      (await db.select().from(credentialAdmins).where(eq(credentialAdmins.credentialId, credentialId)))
        .map((row) => row.userId).sort(),
    noteIds: async (credentialId: string) =>
      (await db.select().from(noteCredentials).where(eq(noteCredentials.credentialId, credentialId))).map((row) => row.noteId),
    actions: async (resourceId: string) =>
      (await db.select().from(auditLogs).where(and(eq(auditLogs.organizationId, organizationId), eq(auditLogs.resourceId, resourceId))))
        .map((row) => row.action).sort(),
  }
}

describe('キーの入れ替え（実 DB）', () => {
  let ctx: Awaited<ReturnType<typeof setup>>
  beforeEach(async () => {
    ctx = await setup()
  })

  it('確認画面には、引き継ぐものと上書きされる値、権限がなく引き継げないノートの数を出す', async () => {
    const { id, organizationId, requester } = ctx
    const preview = await getReplacementPreview({ organizationId, credentialId: id.old, successorId: id.next, requester })
    expect(preview).toEqual({
      locationCount: 2,
      adminNames: [id.owner],
      ownerTeamName: { before: null, after: 'Platform' },
      purpose: { before: '検証', after: 'デプロイ' },
      sensitivityLevel: { before: 'medium', after: 'high' },
      rotationPeriodDays: { before: null, after: 30 },
      noteTitles: ['自分のノート'],
      skippedNoteCount: 1,
    })
  })

  it('選んだ内容を引き継ぎ、古いキーの紐付けは残す', async () => {
    const { id } = ctx
    await expect(ctx.replace()).resolves.toEqual({ successorId: id.next })

    expect(await ctx.find(id.next)).toMatchObject({
      replacesCredentialId: id.old, purpose: 'デプロイ', sensitivityLevel: 'high', rotationPeriodDays: 30,
      ownerTeamId: id.team, name: '新しいキー', plannedAction: null,
    })
    expect(await ctx.locationIds(id.next)).toEqual([id.shared, id.only].sort())
    expect(await ctx.locationIds(id.old)).toEqual([id.shared, id.only, id.archived].sort())
    expect(await ctx.adminIds(id.next)).toEqual([id.member, id.owner].sort())
    expect(await ctx.noteIds(id.next)).toEqual([id.ownNote])
    expect((await ctx.find(id.old)).plannedAction).toBe('revoke')

    expect(await ctx.actions(id.old)).toEqual(['credential.planned_action_update', 'credential.replace'])
    expect(await ctx.actions(id.next)).toEqual([
      'credential.replace', 'credential.update', 'credential_admin.add', 'note_credential.add',
    ])
  })

  it('チェックを外した項目は、新しいキーの値を変えない', async () => {
    const { id } = ctx
    await ctx.replace({ inherit: INHERIT_NONE, planRevoke: false })
    expect(await ctx.find(id.next)).toMatchObject({
      replacesCredentialId: id.old, purpose: '検証', sensitivityLevel: 'medium', rotationPeriodDays: null, ownerTeamId: null,
    })
    expect(await ctx.locationIds(id.next)).toEqual([id.shared])
    expect(await ctx.adminIds(id.next)).toEqual([id.member])
    expect(await ctx.noteIds(id.next)).toEqual([])
    expect((await ctx.find(id.old)).plannedAction).toBeNull()
  })

  it('古いキーで未設定の項目は、新しいキーの値を消さない', async () => {
    const { id } = ctx
    await db
      .update(identityCredentials)
      .set({ purpose: null, rotationPeriodDays: null, ownerTeamId: null })
      .where(eq(identityCredentials.id, id.old))
    await db.update(identityCredentials).set({ rotationPeriodDays: 60 }).where(eq(identityCredentials.id, id.next))
    await ctx.replace()
    expect(await ctx.find(id.next)).toMatchObject({ purpose: '検証', rotationPeriodDays: 60 })
  })

  it('すでに書かれている廃止予定のメモは残す', async () => {
    const { id } = ctx
    await db
      .update(identityCredentials)
      .set({ plannedAction: 'revoke', plannedActionNote: '月末まで' })
      .where(eq(identityCredentials.id, id.old))
    await ctx.replace()
    expect((await ctx.find(id.old)).plannedActionNote).toBe('月末まで')
  })

  it('新しいキーを同時に登録できる。管理者を引き継ぐなら、操作した人は管理者にしない', async () => {
    const { id } = ctx
    const { successorId } = await ctx.replace({ successor: { name: '2027 年のキー', identifierHint: ' ab12 ' } })
    expect(await ctx.find(successorId)).toMatchObject({
      name: '2027 年のキー', identifierHint: 'ab12', serviceId: id.service, keyTypeId: id.keyType,
      replacesCredentialId: id.old, purpose: 'デプロイ',
    })
    expect(await ctx.adminIds(successorId)).toEqual([id.owner])
  })

  it('同時に登録したキーに管理者を引き継がないなら、操作した人を管理者にする', async () => {
    const { successorId } = await ctx.replace({ successor: { name: 'x' }, inherit: INHERIT_NONE })
    expect(await ctx.adminIds(successorId)).toEqual([ctx.id.member])
  })

  it('引き継ぎに失敗したら、新しいキーも登録しない', async () => {
    const { organizationId } = ctx
    await ctx.replace()
    const before = await db.select().from(identityCredentials).where(eq(identityCredentials.organizationId, organizationId))
    await expect(ctx.replace({ successor: { name: 'x' } })).rejects.toMatchObject({ code: 'ALREADY_REPLACED' })
    const after = await db.select().from(identityCredentials).where(eq(identityCredentials.organizationId, organizationId))
    expect(after).toHaveLength(before.length)
  })

  it('同時に実行しても、入れ替え先は 1 つになる', async () => {
    const results = await Promise.allSettled([
      ctx.replace({ successor: { name: 'a' } }),
      ctx.replace({ successor: { name: 'b' } }),
      ctx.replace(),
    ])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    for (const result of results) {
      if (result.status === 'rejected') expect(result.reason).toMatchObject({ code: 'ALREADY_REPLACED' })
    }
  })

  it('アーカイブ済みのキーからは引き継げない', async () => {
    await db.update(identityCredentials).set({ status: 'archived' }).where(eq(identityCredentials.id, ctx.id.old))
    await expect(ctx.replace()).rejects.toMatchObject({ code: 'ARCHIVED' })
  })

  it('インテグレーションに預けたキーは、古いキーにも新しいキーにもできない', async () => {
    const { id, organizationId } = ctx
    const integrationId = createId()
    await db.insert(integrations).values({ id: integrationId, organizationId, type: 'github', displayName: 'GH', config: {} })
    await db.update(identityCredentials).set({ managedIntegrationId: integrationId }).where(eq(identityCredentials.id, id.next))
    await expect(ctx.replace()).rejects.toMatchObject({ code: 'INVALID_SUCCESSOR' })

    await db.update(identityCredentials).set({ managedIntegrationId: null }).where(eq(identityCredentials.id, id.next))
    await db.update(identityCredentials).set({ managedIntegrationId: integrationId }).where(eq(identityCredentials.id, id.old))
    await expect(ctx.replace()).rejects.toMatchObject({ code: 'MANAGED_BY_INTEGRATION' })
  })

  it.each([
    ['アーカイブ済み', () => ({ status: 'archived' })],
    ['キータイプが違う', () => ({ keyTypeId: ctx.id.otherKeyType })],
  ])('%sの Credential は新しいキーに選べない', async (_, values) => {
    await db.update(identityCredentials).set(values()).where(eq(identityCredentials.id, ctx.id.next))
    await expect(ctx.replace()).rejects.toMatchObject({ code: 'INVALID_SUCCESSOR' })
  })

  it('自分自身や、入れ替え済みの古いキーは新しいキーに選べない（記録が循環しない）', async () => {
    const { id } = ctx
    await expect(ctx.replace({ successor: { id: id.old } })).rejects.toMatchObject({ code: 'INVALID_SUCCESSOR' })
    await ctx.replace()
    await expect(ctx.replace({ credentialId: id.next, successor: { id: id.old } })).rejects.toMatchObject({
      code: 'INVALID_SUCCESSOR',
    })
  })

  it('入れ替えたキーはローテーションのタスクから外れ、記録を取り消すと戻る', async () => {
    const { id, organizationId } = ctx
    const dueIds = async () => (await getRotationDueTasks(organizationId)).map((task) => task.credentialId)
    expect(await dueIds()).toEqual([id.old])
    await ctx.replace({ planRevoke: false })
    expect(await dueIds()).toEqual([])
    await ctx.undo()
    expect(await dueIds()).toEqual([id.old])
  })

  it('取り消すとつながりだけが消え、引き継いだ内容は残る', async () => {
    const { id, organizationId } = ctx
    await ctx.replace()
    expect((await getCredentialReplacements(organizationId, await ctx.find(id.old))).replacedBy?.id).toBe(id.next)
    expect((await getCredentialReplacements(organizationId, await ctx.find(id.next))).replaces?.id).toBe(id.old)

    await ctx.undo()
    expect(await ctx.find(id.next)).toMatchObject({ replacesCredentialId: null, purpose: 'デプロイ' })
    expect((await ctx.find(id.old)).plannedAction).toBe('revoke')
    const logs = await db
      .select()
      .from(auditLogs)
      .where(and(inArray(auditLogs.resourceId, [id.old, id.next]), eq(auditLogs.action, 'credential.replace_undo')))
    expect(logs.map((log) => log.resourceId).sort()).toEqual([id.old, id.next].sort())
    await expect(ctx.undo()).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
