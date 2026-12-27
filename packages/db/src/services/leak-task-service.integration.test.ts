import { beforeEach, describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import type { LeakFindingInput } from '@seiton/shared'
import {
  auditLogs,
  cancelLeakDismissal,
  credentialAdmins,
  credentialKeyTypes,
  db,
  dismissLeak,
  findResolvedIssueLinkIds,
  getIssueTasksForSubject,
  getLeak,
  getLeakByIdentifier,
  getLeakedTasks,
  identityCredentials,
  importLeakFindings,
  integrations,
  leakDismissals,
  leakFindings,
  organizations,
  services,
  users,
} from '../index'

const KEY = `AKIA${'K'.repeat(16)}`
const OTHER_KEY = `AKIA${'Q'.repeat(16)}`
const GCP_KEY = 'ab12'.repeat(10)
const DAY_MS = 24 * 60 * 60 * 1000

async function setupOrg() {
  const organizationId = createId()
  const [userId, serviceId, keyTypeId] = [createId(), createId(), createId()]
  await db.insert(organizations).values({ id: organizationId, name: 'itest' })
  await db.insert(users).values({ id: userId, organizationId, email: `${userId}@example.com`, name: '担当者' })
  await db.insert(services).values({ id: serviceId, organizationId, name: 'AWS' })
  await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'IAM Access Key' })
  return { organizationId, userId, serviceId, keyTypeId, actor: { actorType: 'user' as const, actorId: userId } }
}
type Org = Awaited<ReturnType<typeof setupOrg>>

async function connect(org: Org, over: Partial<typeof integrations.$inferInsert> = {}) {
  const id = createId()
  await db
    .insert(integrations)
    .values({ id, organizationId: org.organizationId, type: 'aws', displayName: 'AWS', config: {}, ...over })
  return id
}

async function addCredential(org: Org, over: Partial<typeof identityCredentials.$inferInsert> = {}) {
  const id = createId()
  const { organizationId, serviceId, keyTypeId } = org
  await db
    .insert(identityCredentials)
    .values({ id, organizationId, serviceId, keyTypeId, identifierHint: KEY, name: 'ci-deploy', ...over })
  return id
}

const finding = (over: Partial<LeakFindingInput> = {}): LeakFindingInput => ({
  kind: 'aws_access_key',
  identifier: KEY,
  repository: 'owner/repo',
  path: '.env',
  line: 1,
  commitSha: 'a'.repeat(40),
  ...over,
})

const importFindings = (org: Org, ...findings: LeakFindingInput[]) =>
  importLeakFindings({ organizationId: org.organizationId, actor: org.actor, source: 'gitleaks', findings })

const openTasks = async (org: Org, userId?: string) => (await getLeakedTasks(org.organizationId, userId)).open

describe('漏洩したキーと台帳の突合', () => {
  let org: Org
  beforeEach(async () => {
    org = await setupOrg()
  })

  describe('台帳にあるキー', () => {
    const now = Date.now()
    // [説明, Credential の状態, 同期しているか, 期待する状態（null はタスクに出さない）]
    it.each<[string, Partial<typeof identityCredentials.$inferInsert>, 'synced' | 'disconnected' | 'manual', string | null]>([
      ['使える', { issuerStatus: 'active' }, 'synced', 'active'],
      ['無効化されただけ', { issuerStatus: 'inactive' }, 'synced', 'inactive'],
      ['失効済み', { issuerStatus: 'expired' }, 'synced', null],
      ['発行元の一覧から消えた', { issuerMissingSince: new Date(now) }, 'synced', null],
      ['有効期限切れ', { issuerExpiresAt: new Date(now - DAY_MS) }, 'synced', null],
      ['有効期限の前', { issuerExpiresAt: new Date(now + DAY_MS) }, 'synced', 'active'],
      ['アーカイブ済みだが発行元で使える', { status: 'archived', issuerStatus: 'active' }, 'synced', 'active'],
      ['切断済みの連携のもので、アーカイブ済み', { status: 'archived', issuerStatus: 'active' }, 'disconnected', null],
      ['手動で登録', {}, 'manual', 'active'],
      ['手動で登録し、アーカイブ済み', { status: 'archived' }, 'manual', null],
    ])('%s', async (_name, state, sync, expected) => {
      const sourceIntegrationId =
        sync === 'manual' ? null : await connect(org, { status: sync === 'synced' ? 'active' : 'disconnected' })
      const credentialId = await addCredential(org, { ...state, sourceIntegrationId })
      await importFindings(org, finding())

      expect(await openTasks(org)).toMatchObject(
        expected === null ? [] : [{ state: expected, credentialId, isSynced: sync === 'synced' }],
      )
      expect(await getLeakByIdentifier(org.organizationId, KEY)).toMatchObject({
        state: expected ?? 'resolved',
        credentialId,
      })
    })

    it('同じ ID のものが複数あれば、発行元と同期しているほうの状態を使う', async () => {
      await addCredential(org, { name: '手動' })
      const synced = await addCredential(org, { issuerStatus: 'expired', sourceIntegrationId: await connect(org) })
      await importFindings(org, finding())

      expect(await openTasks(org)).toEqual([])
      expect(await getLeakByIdentifier(org.organizationId, KEY)).toMatchObject({ credentialId: synced })
    })

    it('キーごとに 1 件にまとめ、最後に見つかった場所と数を出す', async () => {
      await addCredential(org)
      await importFindings(org, finding())
      await db.update(leakFindings).set({ firstDetectedAt: new Date(now - DAY_MS) })
        .where(eq(leakFindings.organizationId, org.organizationId))
      await importFindings(org, finding({ repository: 'owner/newer' }))

      expect(await openTasks(org)).toMatchObject([{ placeCount: 2, repository: 'owner/newer' }])
      const leak = await getLeakByIdentifier(org.organizationId, KEY)
      expect(leak!.places.map((place) => place.repository)).toEqual(['owner/newer', 'owner/repo'])
    })

    it('Issue を作る理由になる', async () => {
      const id = await addCredential(org)
      await importFindings(org, finding())
      const tasks = await getIssueTasksForSubject(org.organizationId, { type: 'credential', id })
      expect(tasks.map((task) => task.taskType)).toContain('leaked')
    })
  })

  it('台帳にないキーは、接続済みなら 1 件ずつ、未接続ならサービスごとにまとめる', async () => {
    await connect(org)
    await importFindings(
      org,
      finding(),
      finding({ kind: 'gcp_service_account_key', identifier: GCP_KEY }),
      finding({ kind: 'gcp_service_account_key', identifier: 'cd34'.repeat(10) }),
    )

    expect(await openTasks(org)).toEqual([
      expect.objectContaining({ state: 'unregistered', serviceName: 'AWS', identifierHint: KEY }),
      { taskType: 'leaked', state: 'not_connected', serviceName: 'Google Cloud', keyCount: 2 },
    ])
  })

  it('使えるもの、台帳にないもの、無効化済みの順に並べる', async () => {
    const sourceIntegrationId = await connect(org)
    await addCredential(org, { identifierHint: OTHER_KEY, issuerStatus: 'inactive', sourceIntegrationId })
    await addCredential(org, { sourceIntegrationId })
    await importFindings(org, finding(), finding({ identifier: OTHER_KEY }), finding({ identifier: `AKIA${'Z'.repeat(16)}` }))

    expect((await openTasks(org)).map((task) => task.state)).toEqual(['active', 'unregistered', 'inactive'])
  })

  it('自分のタスクには、自分が管理するものだけを出す', async () => {
    await connect(org)
    const mine = await addCredential(org)
    await addCredential(org, { identifierHint: OTHER_KEY })
    await db.insert(credentialAdmins).values({ id: createId(), credentialId: mine, userId: org.userId })
    await importFindings(org, finding(), finding({ identifier: OTHER_KEY }), finding({ identifier: `AKIA${'Z'.repeat(16)}` }))

    expect(await openTasks(org, org.userId)).toMatchObject([{ credentialId: mine }])
  })

  it('スキャンで作られた Credential と重なっていても、手動で登録したほうの管理者のタスクに出す', async () => {
    const manual = await addCredential(org)
    const synced = await addCredential(org, { sourceIntegrationId: await connect(org), issuerStatus: 'active' })
    await db.insert(credentialAdmins).values({ id: createId(), credentialId: manual, userId: org.userId })
    await importFindings(org, finding())
    expect(await openTasks(org, org.userId)).toMatchObject([{ credentialId: synced }])
  })

  it('ほかの組織の台帳・漏洩・対応不要とは混ざらない', async () => {
    const other = await setupOrg()
    await connect(org)
    await addCredential(other)
    await importFindings(other, finding())
    await importFindings(org, finding())
    const foreign = await getLeakByIdentifier(other.organizationId, KEY)
    await dismissLeak({ ...org, leakId: (await getLeakByIdentifier(org.organizationId, KEY))!.id, reason: 'test', note: null, coveredUntil: new Date() })

    expect(await getLeak(org.organizationId, foreign!.id)).toBeNull()
    expect((await getLeakedTasks(org.organizationId)).dismissed).toMatchObject([{ state: 'unregistered' }])
    expect(await openTasks(other)).toHaveLength(1)
    await expect(dismissLeak({ ...org, leakId: foreign!.id, reason: 'test', note: null, coveredUntil: new Date() })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })

  describe('対応不要', () => {
    const leakId = async () => (await getLeakByIdentifier(org.organizationId, KEY))!.id
    const logs = (resourceType: string) =>
      db.select().from(auditLogs)
        .where(and(eq(auditLogs.organizationId, org.organizationId), eq(auditLogs.resourceType, resourceType)))

    it('タスクから外し、取り消すと戻す。どちらも Credential の履歴に残す', async () => {
      const credentialId = await addCredential(org)
      await importFindings(org, finding())
      await dismissLeak({ ...org, leakId: await leakId(), reason: 'accepted', note: '月末に廃止', coveredUntil: new Date() })

      const { open, dismissed } = await getLeakedTasks(org.organizationId)
      expect(open).toEqual([])
      expect(dismissed).toMatchObject([{ credentialId, isDismissed: true }])
      expect(await getLeakByIdentifier(org.organizationId, KEY)).toMatchObject({
        dismissal: { reason: 'accepted', note: '月末に廃止', dismissedByName: '担当者' },
      })

      await cancelLeakDismissal({ ...org, leakId: await leakId() })
      expect(await openTasks(org)).toMatchObject([{ credentialId, isDismissed: false }])
      const entries = await logs('identity_credential')
      expect(entries.map((log) => log.action).sort()).toEqual(['leak.dismiss', 'leak.dismiss_cancel'])
      expect(entries.every((log) => log.resourceId === credentialId)).toBe(true)
    })

    it('見ていた場所より後に見つかった場所は、対応不要にしない', async () => {
      await connect(org)
      await importFindings(org, finding())
      const seen = (await getLeakByIdentifier(org.organizationId, KEY))!
      await new Promise((resolve) => setTimeout(resolve, 5))
      await importFindings(org, finding({ path: 'production.env' }))
      await dismissLeak({
        ...org, leakId: seen.id, reason: 'test', note: null, coveredUntil: seen.places[0]!.firstDetectedAt,
      })
      expect(await openTasks(org)).toHaveLength(1)
    })

    it('キーは使えるままなので、Issue を解消済みとして閉じず、新しくも作らせない', async () => {
      const credentialId = await addCredential(org)
      const links = [{ id: 'link', credentialId, locationId: null }]
      await importFindings(org, finding())
      await dismissLeak({ ...org, leakId: await leakId(), reason: 'accepted', note: null, coveredUntil: new Date() })

      expect(await findResolvedIssueLinkIds(org.organizationId, links)).toEqual(new Set())
      expect(await getIssueTasksForSubject(org.organizationId, { type: 'credential', id: credentialId })).toEqual([])

      await db.update(identityCredentials).set({ status: 'archived' }).where(eq(identityCredentials.id, credentialId))
      expect(await findResolvedIssueLinkIds(org.organizationId, links)).toEqual(new Set(['link']))
    })

    it('同じ場所を取り込み直しても戻さず、新しい場所で見つかったら戻す', async () => {
      await connect(org)
      await importFindings(org, finding())
      await dismissLeak({ ...org, leakId: await leakId(), reason: 'test', note: null, coveredUntil: new Date() })
      expect(await logs('leak')).toHaveLength(1)

      await importFindings(org, finding({ line: 9 }))
      expect(await openTasks(org)).toEqual([])

      await db.update(leakDismissals).set({ coveredUntil: new Date(Date.now() - 1000) })
        .where(eq(leakDismissals.organizationId, org.organizationId))
      await db.update(leakFindings).set({ firstDetectedAt: new Date(Date.now() - DAY_MS) })
        .where(eq(leakFindings.organizationId, org.organizationId))
      await importFindings(org, finding({ path: 'new' }))
      expect(await openTasks(org)).toHaveLength(1)

      // もう一度対応不要にできる
      await dismissLeak({ ...org, leakId: await leakId(), reason: 'revoked', note: null, coveredUntil: new Date() })
      expect(await openTasks(org)).toEqual([])
    })
  })
})
