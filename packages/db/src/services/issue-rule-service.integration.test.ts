import { beforeEach, describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import {
  auditLogs,
  credentialKeyTypes,
  db,
  deleteTeam,
  disconnectIntegration,
  getIssueLabelsForSubject,
  identityCredentials,
  identityLocations,
  integrations,
  listIssueRules,
  locationTypes,
  noteCredentials,
  notes,
  organizations,
  saveIssueRules,
  services,
  teams,
  users,
  type IssueRuleInput,
} from '../index'

/** 一意制約・チームの削除・ノートからの引き継ぎが要なので、実 DB で確かめる */

async function setupOrg() {
  const ids = {
    organizationId: createId(),
    userId: createId(),
    integrationId: createId(),
    platformId: createId(),
    dataId: createId(),
    credentialId: createId(),
    locationId: createId(),
  }
  const { organizationId } = ids
  const [serviceId, keyTypeId, typeId] = [createId(), createId(), createId()]
  await db.insert(organizations).values({ id: organizationId, name: 'itest' })
  await db.insert(users).values({ id: ids.userId, organizationId, email: `${ids.userId}@example.com`, name: 'itest' })
  await db.insert(teams).values([
    { id: ids.platformId, organizationId, name: 'Platform' },
    { id: ids.dataId, organizationId, name: 'Data' },
  ])
  await db.insert(integrations).values({
    id: ids.integrationId, organizationId, type: 'github_issues', displayName: 'GitHub Issues', config: {},
  })
  await db.insert(services).values({ id: serviceId, organizationId, name: 'Svc' })
  await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'API Key' })
  await db.insert(locationTypes).values({ id: typeId, serviceId, name: 'Repository' })
  await db.insert(identityCredentials).values({ id: ids.credentialId, organizationId, serviceId, keyTypeId })
  await db.insert(identityLocations).values({
    id: ids.locationId, organizationId, serviceId, typeId, identifier: 'TOKEN', path: 'my-org/app',
  })
  return { ...ids, actor: { actorType: 'user' as const, actorId: ids.userId } }
}

type Org = Awaited<ReturnType<typeof setupOrg>>

describe('issue-rule-service（実 DB）', () => {
  let org: Org
  beforeEach(async () => {
    org = await setupOrg()
  })

  const save = (rules: IssueRuleInput[], overrides: Partial<Parameters<typeof saveIssueRules>[0]> = {}) =>
    saveIssueRules({
      organizationId: org.organizationId, integrationId: org.integrationId, actor: org.actor, rules, ...overrides,
    })
  const list = (target: Org = org) => listIssueRules(target)
  const labelsOf = (type: 'credential' | 'location') =>
    getIssueLabelsForSubject({
      organizationId: org.organizationId,
      integrationId: org.integrationId,
      subject: { type, id: type === 'credential' ? org.credentialId : org.locationId },
    })
  const audits = () =>
    db.select().from(auditLogs).where(and(
      eq(auditLogs.organizationId, org.organizationId),
      eq(auditLogs.resourceId, org.integrationId),
    ))
  const standardRules = (): IssueRuleInput[] => [
    { teamId: null, labels: ['triage'] },
    { teamId: org.platformId, labels: ['security', 'team:platform'] },
    { teamId: org.dataId, labels: ['Security', 'team:data'] },
  ]

  it('まとめて置き換え、変わったときだけ前後の内容を接続の監査ログに残す', async () => {
    await save(standardRules())
    expect(await list()).toEqual([
      { team: { id: org.dataId, name: 'Data' }, labels: ['Security', 'team:data'] },
      { team: { id: org.platformId, name: 'Platform' }, labels: ['security', 'team:platform'] },
      { team: null, labels: ['triage'] },
    ])

    await save(standardRules())
    expect(await audits()).toHaveLength(1)

    await save([{ teamId: null, labels: ['triage'] }])
    expect(await list()).toEqual([{ team: null, labels: ['triage'] }])
    const logs = await audits()
    expect(logs).toHaveLength(2)
    expect(logs.find((log) => (log.after as { config: { issueRules: unknown[] } }).config.issueRules.length === 1)).toMatchObject({
      action: 'integration.config_update',
      before: { config: { issueRules: [{ team: 'Data' }, { team: 'Platform' }, { team: null }] } },
      after: { config: { issueRules: [{ team: null, labels: ['triage'] }] } },
    })
  })

  it('ほかの組織のチームが混ざっていれば、何も変えない', async () => {
    const other = await setupOrg()
    await save(standardRules())
    const before = await list()
    await expect(save([{ teamId: org.platformId, labels: ['x'] }, { teamId: other.platformId, labels: ['x'] }]))
      .rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await list()).toEqual(before)
  })

  it('ほかの組織の接続と、切断した接続には保存できない', async () => {
    const other = await setupOrg()
    const rules = [{ teamId: null, labels: ['x'] }]
    await expect(save(rules, { integrationId: other.integrationId })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await list(other)).toEqual([])

    await disconnectIntegration({ ...org, deleteAssociatedData: false, deleteCredential: async () => {} })
    await expect(save(rules)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('ほかの組織の設定は読めない', async () => {
    const other = await setupOrg()
    await save([{ teamId: null, labels: ['triage'] }])
    const scope = { organizationId: other.organizationId, integrationId: org.integrationId }
    expect(await listIssueRules(scope)).toEqual([])
    expect(await getIssueLabelsForSubject({ ...scope, subject: { type: 'location', id: org.locationId } })).toEqual([])
  })

  it('チームを削除すると、その設定だけがなくなる', async () => {
    await save(standardRules())
    await deleteTeam({ organizationId: org.organizationId, teamId: org.platformId, actor: org.actor })
    expect(await list()).toEqual([
      { team: { id: org.dataId, name: 'Data' }, labels: ['Security', 'team:data'] },
      { team: null, labels: ['triage'] },
    ])
  })

  describe('対象に付けるラベル', () => {
    it('設定がなければ付けない', async () => {
      expect(await labelsOf('credential')).toEqual([])
    })

    it.each(['credential', 'location'] as const)('%s のオーナーチームの設定を使い、なければ残りの設定を使う', async (type) => {
      const table = type === 'credential' ? identityCredentials : identityLocations
      const id = type === 'credential' ? org.credentialId : org.locationId
      const setTeam = (ownerTeamId: string) => db.update(table).set({ ownerTeamId }).where(eq(table.id, id))

      await save(standardRules())
      expect(await labelsOf(type)).toEqual(['triage'])

      await setTeam(org.platformId)
      expect(await labelsOf(type)).toEqual(['security', 'team:platform'])

      // 設定のないチーム
      await save([{ teamId: null, labels: ['triage'] }, { teamId: org.dataId, labels: ['team:data'] }])
      expect(await labelsOf(type)).toEqual(['triage'])
    })

    it('ノートから複数のチームを引き継いでいれば、すべてのラベルを重複なく付ける', async () => {
      await save(standardRules())
      for (const ownerTeamId of [org.platformId, org.dataId]) {
        const noteId = createId()
        await db.insert(notes).values({ id: noteId, organizationId: org.organizationId, title: noteId, ownerTeamId })
        await db.insert(noteCredentials).values({ id: createId(), noteId, credentialId: org.credentialId })
      }
      expect(await labelsOf('credential')).toEqual(['Security', 'team:data', 'team:platform'])

      // 自身の設定があれば、ノートより優先する
      await db.update(identityCredentials).set({ ownerTeamId: org.platformId }).where(eq(identityCredentials.id, org.credentialId))
      expect(await labelsOf('credential')).toEqual(['security', 'team:platform'])
    })
  })
})
