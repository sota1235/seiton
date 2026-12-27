import { describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import {
  apiTokens,
  auditLogs,
  createInvitation,
  credentialAdmins,
  credentialKeyTypes,
  db,
  identityCredentials,
  noteAdmins,
  notes,
  organizations,
  removeUser,
  resolveSignIn,
  services,
  teamMembers,
  teams,
  updateAllowedDomains,
  users,
} from '../index'

const at = (id: string) => `${id}@${id}.example.com`

async function setup() {
  const organizationId = createId()
  await db.insert(organizations).values({ id: organizationId, name: 'itest' })
  const addUser = async (role: 'admin' | 'member') => {
    const id = createId()
    await db.insert(users).values({ id, organizationId, email: at(id), name: id, role })
    return id
  }
  const admin = await addUser('admin')
  const target = await addUser('admin')
  const other = await addUser('member')
  const remove = (targetUserId: string, actorId = admin) =>
    removeUser({ targetUserId, organizationId, actor: { actorType: 'user', actorId } })
  return { organizationId, admin, target, other, remove }
}

const findActive = (email: string) =>
  db.query.users.findFirst({ where: and(eq(users.email, email), isNull(users.removedAt)) })

describe('removeUser（実 DB）', () => {
  it('チームと API トークンを片付け、その人だけが管理者だったものは操作した人が引き継ぐ', async () => {
    const { organizationId, admin, target, other, remove } = await setup()

    const teamId = createId()
    await db.insert(teams).values({ id: teamId, organizationId, name: 'itest' })
    await db.insert(teamMembers).values({ id: createId(), teamId, userId: target })
    await db.insert(apiTokens).values({
      id: createId(),
      organizationId,
      userId: target,
      name: 'itest',
      tokenHash: createId(),
      identifierHint: 'xxxx',
      scope: 'read',
      expiresAt: new Date(Date.now() + 86_400_000),
    })

    const [serviceId, keyTypeId] = [createId(), createId()]
    await db.insert(services).values({ id: serviceId, organizationId, name: 'itest' })
    await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'itest' })
    const [sole, shared, unrelated] = [createId(), createId(), createId()]
    await db
      .insert(identityCredentials)
      .values([sole, shared, unrelated].map((id) => ({ id, organizationId, serviceId, keyTypeId })))
    await db.insert(credentialAdmins).values(
      [
        [sole, target],
        [shared, target],
        [shared, other],
        [unrelated, other],
      ].map(([credentialId, userId]) => ({ id: createId(), credentialId: credentialId!, userId: userId! })),
    )
    const noteId = createId()
    await db.insert(notes).values({ id: noteId, organizationId, title: 'itest', createdBy: target })
    await db.insert(noteAdmins).values({ id: createId(), noteId, userId: target })

    await remove(target)

    expect(await db.query.teamMembers.findMany({ where: eq(teamMembers.teamId, teamId) })).toEqual([])
    expect((await db.query.apiTokens.findFirst({ where: eq(apiTokens.userId, target) }))?.revokedAt).not.toBeNull()
    const admins = await db.query.credentialAdmins.findMany({
      where: inArray(credentialAdmins.credentialId, [sole, shared, unrelated]),
    })
    expect(Object.fromEntries(admins.map((row) => [row.credentialId, row.userId]))).toEqual({
      [sole]: admin,
      [shared]: other,
      [unrelated]: other,
    })
    expect(admins).toHaveLength(3)
    expect(await db.query.noteAdmins.findMany({ where: eq(noteAdmins.noteId, noteId) })).toMatchObject([
      { userId: admin },
    ])
    const [log] = await db.query.auditLogs.findMany({ where: eq(auditLogs.resourceId, target) })
    expect(log).toMatchObject({
      action: 'user.remove',
      after: { revokedApiTokens: 1, takenOver: { credentials: 1, locations: 0, notes: 1 } },
    })
  })

  it('自分自身・ほかの組織の人・すでに外した人は外せない', async () => {
    const { admin, target, remove } = await setup()
    const another = await setup()

    await expect(remove(admin)).rejects.toMatchObject({ code: 'SELF_REMOVE' })
    await expect(remove(another.target)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await remove(target)
    await expect(remove(target)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('管理者が互いを同時に外しても、1 人は残る', async () => {
    const { organizationId, admin, target, remove } = await setup()
    const results = await Promise.allSettled([remove(target, admin), remove(admin, target)])

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { code: 'NOT_ADMIN' } })
    const admins = await db.query.users.findMany({
      where: and(eq(users.organizationId, organizationId), eq(users.role, 'admin'), isNull(users.removedAt)),
    })
    expect(admins).toHaveLength(1)
  })

  it('外した人は、許可したドメインの人でも招待なしでは戻れない。招待すれば新しいユーザーとして戻れる', async () => {
    const { organizationId, admin, target, remove } = await setup()
    const actor = { actorType: 'user', actorId: admin } as const
    const email = at(target)
    await updateAllowedDomains({ actor, organizationId, domains: [`${target}.example.com`] })
    await remove(target)
    const signIn = () => resolveSignIn({ email, name: null, canCreateOrganization: false })

    expect(await signIn()).toBe('not_allowed')

    await createInvitation({ actor, organizationId, email, role: 'member' })
    expect(await signIn()).toBe('joined')
    const rejoined = await findActive(email)
    expect(rejoined).toMatchObject({ organizationId, role: 'member' })
    expect(rejoined?.id).not.toBe(target)
  })
})
