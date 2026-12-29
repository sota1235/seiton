import { beforeEach, describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import {
  credentialAdmins,
  credentialKeyTypes,
  db,
  dismissLeak,
  getLeakByIdentifier,
  identityCredentials,
  importLeakFindings,
  leakFindings,
  listPendingLeaks,
  loadLeaksToNotify,
  markLeaksNotified,
  noteAdmins,
  noteCredentials,
  notes,
  organizations,
  services,
  teams,
  users,
} from '../index'

const KEY = `AKIA${'N'.repeat(16)}`
const OTHER_KEY = `AKIA${'P'.repeat(16)}`
const since = () => new Date(Date.now() - 60_000)

async function setupOrg(deadlineDmEnabled = true) {
  const [organizationId, serviceId, keyTypeId, teamId] = [createId(), createId(), createId(), createId()]
  await db.insert(organizations).values({ id: organizationId, name: 'itest', deadlineDmEnabled })
  await db.insert(services).values({ id: serviceId, organizationId, name: 'AWS' })
  await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'IAM Access Key' })
  await db.insert(teams).values({ id: teamId, organizationId, name: 'Platform' })
  const addUser = async (values: Partial<typeof users.$inferInsert> = {}) => {
    const id = createId()
    await db.insert(users).values({ id, organizationId, email: `${id}@example.com`, name: id, ...values })
    return id
  }
  const addCredential = async (values: Partial<typeof identityCredentials.$inferInsert> = {}) => {
    const id = createId()
    await db.insert(identityCredentials).values({ id, organizationId, serviceId, keyTypeId, identifierHint: KEY, name: 'ci', ...values })
    return id
  }
  const actor = { actorType: 'user' as const, actorId: await addUser() }
  const importKeys = (paths: string, ...identifiers: string[]) =>
    importLeakFindings({
      organizationId, actor, source: 'gitleaks',
      findings: identifiers.map((identifier) => ({
        kind: 'aws_access_key' as const, identifier, repository: 'owner/repo', path: paths, line: 1, commitSha: 'a'.repeat(40),
      })),
    })
  const pending = async (from = since()) => {
    const own = (await listPendingLeaks(from)).find((entry) => entry.organizationId === organizationId)
    return own ? loadLeaksToNotify(own) : []
  }
  return { organizationId, teamId, actor, addUser, addCredential, importKeys, pending }
}

describe('漏洩の通知の対象（実 DB）', () => {
  let org: Awaited<ReturnType<typeof setupOrg>>
  beforeEach(async () => {
    org = await setupOrg()
  })

  it('知らせたキーは、別の場所で見つかっても対象にしない。ほかの組織の同じキーには影響しない', async () => {
    const other = await setupOrg()
    await org.importKeys('.env', KEY, OTHER_KEY)
    await other.importKeys('.env', KEY)

    await markLeaksNotified(org.organizationId, [KEY])
    await org.importKeys('other.env', KEY, OTHER_KEY)

    expect(await org.pending()).toMatchObject([{ identifier: OTHER_KEY, placeCount: 2 }])
    expect(await other.pending()).toMatchObject([{ identifier: KEY }])
  })

  it('期間より前に初めて見つかったキーは、新しい場所が増えても対象にしない', async () => {
    await org.importKeys('.env', KEY)
    await db.update(leakFindings).set({ firstDetectedAt: new Date(Date.now() - 120_000) }).where(eq(leakFindings.organizationId, org.organizationId))
    await org.importKeys('other.env', KEY)

    expect(await org.pending()).toEqual([])
    expect(await org.pending(new Date(Date.now() - 180_000))).toHaveLength(1)
  })

  it.each<[string, Partial<typeof identityCredentials.$inferInsert> | null, string | null]>([
    ['使えるキー', {}, 'active'],
    ['台帳にないキー', null, 'not_connected'],
    ['無効化済み', { issuerStatus: 'inactive' }, null],
    ['失効済み', { issuerStatus: 'expired' }, null],
  ])('%s', async (_name, credential, expected) => {
    if (credential) await org.addCredential(credential)
    await org.importKeys('.env', KEY)
    expect((await org.pending()).map((leak) => leak.state)).toEqual(expected ? [expected] : [])
  })

  it('対応不要にしたキーは対象にしない', async () => {
    await org.importKeys('.env', KEY)
    const leak = await getLeakByIdentifier(org.organizationId, KEY)
    await dismissLeak({
      organizationId: org.organizationId, leakId: leak!.id, reason: 'test', note: null, coveredUntil: new Date(), actor: org.actor,
    })
    expect(await org.pending()).toEqual([])
  })

  it('クエリのパラメーターの上限を超える数のキーがあっても、読み込みと記録ができる', async () => {
    await org.importKeys('.env', KEY)
    const many = Array.from({ length: 70_000 }, (_, i) => `AKIA${String(i).padStart(16, '0')}`)
    const identifiers = [...many, KEY]
    expect(await loadLeaksToNotify({ organizationId: org.organizationId, identifiers })).toMatchObject([{ identifier: KEY }])
    await markLeaksNotified(org.organizationId, identifiers)
    expect(await org.pending()).toEqual([])
  })

  describe('宛先', () => {
    /** 本人が管理者の Credential と、ノート経由の管理者・管理チーム */
    async function addOwners(target: typeof org) {
      const direct = await target.addUser()
      const viaNote = await target.addUser()
      const removed = await target.addUser({ removedAt: new Date() })
      const credentialId = await target.addCredential()
      await db.insert(credentialAdmins).values([direct, removed].map((userId) => ({ id: createId(), credentialId, userId })))
      const noteId = createId()
      await db.insert(notes).values({
        id: noteId, organizationId: target.organizationId, title: 'n', ownerTeamId: target.teamId, createdBy: target.actor.actorId,
      })
      await db.insert(noteCredentials).values({ id: createId(), noteId, credentialId })
      await db.insert(noteAdmins).values({ id: createId(), noteId, userId: viaNote })
      return { direct, viaNote, credentialId }
    }

    it('管理チームと、在籍中の管理者を返す', async () => {
      const { direct, viaNote, credentialId } = await addOwners(org)
      await org.importKeys('.env', KEY)

      const [leak] = await org.pending()
      expect(leak).toMatchObject({ credential: { id: credentialId, name: 'ci' }, ownerTeamIds: [org.teamId] })
      expect(leak!.admins.map(({ userId }) => userId).sort()).toEqual([direct, viaNote].sort())
    })

    it('管理者への DM を有効にしていない組織では、管理者を返さない', async () => {
      const quiet = await setupOrg(false)
      await addOwners(quiet)
      await quiet.importKeys('.env', KEY)
      expect(await quiet.pending()).toMatchObject([{ admins: [], ownerTeamIds: [quiet.teamId] }])
    })
  })
})
