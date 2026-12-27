import { describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import {
  auditLogs,
  cancelInvitation,
  createInvitation,
  db,
  listAllowedDomains,
  listInvitations,
  noteTemplates,
  organizations,
  resolveSignIn,
  updateAllowedDomains,
  users,
} from '../index'

async function createOrganization(domains: string[] = []) {
  const organizationId = createId()
  const adminId = createId()
  await db.insert(organizations).values({ id: organizationId, name: `itest-org-${organizationId}` })
  await db
    .insert(users)
    .values({ id: adminId, organizationId, email: `${adminId}@itest.example`, name: 'admin', role: 'admin' })
  const actor = { actorType: 'user', actorId: adminId } as const
  const setDomains = (next: string[]) => updateAllowedDomains({ actor, organizationId, domains: next })
  if (domains.length > 0) await setDomains(domains)
  const invite = (email: string, role: 'admin' | 'member' = 'member') =>
    createInvitation({ actor, organizationId, email, role })
  const cancel = (invitationId: string) => cancelInvitation({ actor, organizationId, invitationId })
  return { organizationId, setDomains, invite, cancel }
}

const uniqueDomain = () => `${createId()}.example.com`
const findUser = (email: string) => db.query.users.findFirst({ where: eq(users.email, email) })
const signIn = (email: string, canCreateOrganization = false) =>
  resolveSignIn({ email, name: 'Test User', canCreateOrganization })

describe('resolveSignIn（実 DB）', () => {
  it('ドメインを許可している組織に、メンバーとして入る。大文字と小文字は区別しない', async () => {
    const domain = uniqueDomain()
    const { organizationId } = await createOrganization(['a.' + domain, domain])
    const email = `user@${domain.toUpperCase()}`

    expect(await signIn(email)).toBe('joined')
    expect(await findUser(email)).toMatchObject({ organizationId, role: 'member', name: 'Test User' })
  })

  it('許可したドメインのサブドメインや、似たドメインの人は入れない', async () => {
    const domain = uniqueDomain()
    await createOrganization([domain])

    expect(await signIn(`user@sub.${domain}`)).toBe('not_allowed')
    expect(await signIn(`user@x${domain}`)).toBe('not_allowed')
  })

  it('入れる組織がなければ、何も作らない', async () => {
    const email = `user@${uniqueDomain()}`

    expect(await signIn(email)).toBe('not_allowed')
    expect(await findUser(email)).toBeUndefined()
  })

  it('組織を作れる人は、新しい組織の管理者になる。ドメインは自動では許可しない', async () => {
    const domain = uniqueDomain()
    const email = `founder@${domain}`

    expect(await signIn(email, true)).toBe('organization_created')
    const user = await findUser(email)
    expect(user?.role).toBe('admin')
    const organizationId = user!.organizationId
    expect(await listAllowedDomains(organizationId)).toEqual([])
    expect(
      await db.query.noteTemplates.findMany({ where: eq(noteTemplates.organizationId, organizationId) }),
    ).toHaveLength(1)
    expect(await signIn(`next@${domain}`)).toBe('not_allowed')
  })

  it('組織を作れる人でも、許可された組織があればそこに入る', async () => {
    const domain = uniqueDomain()
    const { organizationId } = await createOrganization([domain])
    const email = `founder@${domain}`

    expect(await signIn(email, true)).toBe('joined')
    expect(await findUser(email)).toMatchObject({ organizationId, role: 'member' })
  })

  it('招待された人は、許可ドメインや組織を作れる人の判定より先に、招待した組織へ招待のロールで入る', async () => {
    const domain = uniqueDomain()
    await createOrganization([domain])
    const { organizationId, invite } = await createOrganization()
    const email = `user@${domain}`
    await invite(email.toUpperCase(), 'admin')

    expect(await signIn(email, true)).toBe('joined')
    expect(await findUser(email)).toMatchObject({ organizationId, role: 'admin' })
    expect(await listInvitations(organizationId)).toEqual([])
    expect(await signIn(email)).toBe('existing_user')
  })

  it('取り消した招待では入れない', async () => {
    const { invite, cancel } = await createOrganization()
    const email = `user@${uniqueDomain()}`
    const { id } = await invite(email)
    await cancel(id)

    expect(await signIn(email)).toBe('not_allowed')
    await expect(cancel(id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('同じ人が同時にログインしても、組織は 1 つしかできない', async () => {
    const domain = uniqueDomain()
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => signIn(`founder@${domain}`, true)))

    expect(results.some((r) => r.status === 'fulfilled')).toBe(true)
    expect(await db.query.organizations.findMany({ where: eq(organizations.name, domain) })).toHaveLength(1)
  })

  it('許可をやめても、すでに入っている人はログインできる', async () => {
    const domain = uniqueDomain()
    const { setDomains } = await createOrganization([domain])
    await signIn(`user@${domain}`)
    await setDomains([])

    expect(await signIn(`user@${domain}`)).toBe('existing_user')
    expect(await signIn(`next@${domain}`)).toBe('not_allowed')
  })
})

describe('招待（実 DB）', () => {
  it('すでにいる人と、招待済みの人は招待できない', async () => {
    const domain = uniqueDomain()
    const a = await createOrganization([domain])
    const b = await createOrganization()
    const [member, invited] = [`member@${domain}`, `invited@${domain}`]
    await signIn(member)
    await a.invite(invited)

    await expect(a.invite(member.toUpperCase())).rejects.toMatchObject({ code: 'ALREADY_MEMBER' })
    await expect(a.invite(invited)).rejects.toMatchObject({ code: 'ALREADY_INVITED' })
    await expect(b.invite(member)).rejects.toMatchObject({ code: 'UNAVAILABLE' })
    await expect(b.invite(invited)).rejects.toMatchObject({ code: 'UNAVAILABLE' })
  })

  it('ほかの組織の招待は取り消せない', async () => {
    const a = await createOrganization()
    const b = await createOrganization()
    const { id } = await a.invite(`user@${uniqueDomain()}`)

    await expect(b.cancel(id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await listInvitations(a.organizationId)).toHaveLength(1)
  })
})

describe('updateAllowedDomains（実 DB）', () => {
  it('一覧を置き換え、変更があったときだけ監査ログに残す', async () => {
    const [a, b, c] = [uniqueDomain(), uniqueDomain(), uniqueDomain()]
    const { organizationId, setDomains } = await createOrganization([a, b])
    await setDomains([b, c])
    await setDomains([b, c])

    expect(await listAllowedDomains(organizationId)).toEqual([b, c].sort())
    const logs = await db.query.auditLogs.findMany({ where: eq(auditLogs.organizationId, organizationId) })
    expect(logs.map((log) => log.action)).toEqual(Array(2).fill('organization.allowed_domains_update'))
  })

  it('ほかの組織のドメインは登録できず、元の一覧が残る', async () => {
    const [taken, own] = [uniqueDomain(), uniqueDomain()]
    await createOrganization([taken])
    const { organizationId, setDomains } = await createOrganization([own])

    await expect(setDomains([taken])).rejects.toMatchObject({ code: 'DOMAIN_TAKEN' })
    expect(await listAllowedDomains(organizationId)).toEqual([own])
  })
})
