import { beforeEach, describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import {
  auditLogs,
  credentialKeyTypes,
  db,
  deleteTeam,
  disconnectIntegration,
  getDefaultIssueLabels,
  getIssueLabelsForSubject,
  getTeamIssueLabels,
  identityCredentials,
  identityLocations,
  integrations,
  issueRules,
  locationTypes,
  noteCredentials,
  notes,
  organizations,
  saveDefaultIssueLabels,
  saveTeamIssueLabels,
  services,
  teamMembers,
  teams,
  users,
} from '../index'

/** チームへの所属・チームの削除・ノートからの引き継ぎが要なので、実 DB で確かめる */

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
    id: ids.integrationId, organizationId, type: 'github_issues', displayName: 'GitHub Issues',
    config: { issueRepository: 'my-org/tasks' },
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

const integrationType = 'github_issues'
const connection = { integrationType, destination: { name: 'my-org/tasks', url: 'https://github.com/my-org/tasks' } }

describe('issue-rule-service（実 DB）', () => {
  let org: Org
  beforeEach(async () => {
    org = await setupOrg()
  })

  const saveTeam = (teamId: string, labels: string[], overrides: Partial<Parameters<typeof saveTeamIssueLabels>[0]> = {}) =>
    saveTeamIssueLabels({ organizationId: org.organizationId, teamId, role: 'admin', integrationType, labels, actor: org.actor, ...overrides })
  const saveDefault = (labels: string[], overrides: Partial<Parameters<typeof saveDefaultIssueLabels>[0]> = {}) =>
    saveDefaultIssueLabels({
      organizationId: org.organizationId, integrationId: org.integrationId, labels, actor: org.actor, ...overrides,
    })
  const getTeam = (teamId: string, role: 'admin' | 'member' = 'admin') =>
    getTeamIssueLabels({ organizationId: org.organizationId, teamId, role, userId: org.userId })
  const labelsOf = (type: 'credential' | 'location') =>
    getIssueLabelsForSubject({
      organizationId: org.organizationId,
      integrationType,
      subject: { type, id: type === 'credential' ? org.credentialId : org.locationId },
    })
  const audits = (resourceId: string) =>
    db.select().from(auditLogs).where(and(
      eq(auditLogs.organizationId, org.organizationId),
      eq(auditLogs.resourceId, resourceId),
    ))
  const disconnect = () => disconnectIntegration({ ...org, deleteAssociatedData: false, deleteCredential: async () => {} })
  const setStandardLabels = async () => {
    await saveDefault(['triage'])
    await saveTeam(org.platformId, ['security', 'team:platform'])
    await saveTeam(org.dataId, ['Security', 'team:data'])
  }

  it('チームごとに置き換え、変わったときだけ監査ログに残す', async () => {
    await setStandardLabels()
    await saveTeam(org.platformId, ['security', 'team:platform'])
    expect(await audits(org.platformId)).toHaveLength(1)

    await saveTeam(org.platformId, [])
    expect((await getTeam(org.platformId)).integrations).toEqual([{ ...connection, labels: [] }])
    expect((await getTeam(org.dataId)).integrations).toEqual([{ ...connection, labels: ['Security', 'team:data'] }])
    expect(await getDefaultIssueLabels(org.organizationId, integrationType)).toEqual(['triage'])
    expect((await audits(org.platformId)).filter((log) => log.before !== null)).toContainEqual(expect.objectContaining({
      action: 'team.issue_labels_update',
      before: { integrationType, issueLabels: ['security', 'team:platform'] },
      after: { integrationType, issueLabels: [] },
    }))
    expect(await audits(org.integrationId)).toMatchObject([
      { action: 'integration.config_update', after: { config: { defaultIssueLabels: ['triage'] } } },
    ])
  })

  it('admin でなければ、所属するチームのラベルだけを変えられる', async () => {
    await db.insert(teamMembers).values({ id: createId(), teamId: org.platformId, userId: org.userId })
    await saveTeam(org.platformId, ['mine'], { role: 'member' })
    expect(await getTeam(org.platformId, 'member')).toEqual({ canManage: true, integrations: [{ ...connection, labels: ['mine'] }] })

    await expect(saveTeam(org.dataId, ['x'], { role: 'member' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(await getTeam(org.dataId, 'member')).toEqual({ canManage: false, integrations: [{ ...connection, labels: [] }] })
  })

  it('ほかの組織のチームと接続は、読むことも変えることもできない', async () => {
    const other = await setupOrg()
    await expect(saveTeam(other.platformId, ['x'])).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(getTeam(other.platformId)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(saveDefault(['x'], { integrationId: other.integrationId })).rejects.toMatchObject({ code: 'NOT_FOUND' })

    await saveDefault(['triage'])
    expect(await getDefaultIssueLabels(other.organizationId, integrationType)).toEqual([])
  })

  it('切断すると既定のラベルを変えられなくなるが、設定は残る', async () => {
    await setStandardLabels()
    await disconnect()
    await expect(saveDefault(['x'])).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect((await getTeam(org.platformId)).integrations).toEqual([])
    await db.update(identityLocations).set({ ownerTeamId: org.platformId }).where(eq(identityLocations.id, org.locationId))
    expect(await labelsOf('location')).toEqual(['security', 'team:platform'])
    expect(await getDefaultIssueLabels(org.organizationId, integrationType)).toEqual(['triage'])
  })

  it('作る先が受け付けないラベルは保存しない', async () => {
    const tooLong = ['a'.repeat(51)]
    await expect(saveTeam(org.platformId, tooLong)).rejects.toMatchObject({ code: 'INVALID_LABELS' })
    await expect(saveDefault(tooLong)).rejects.toMatchObject({ code: 'INVALID_LABELS' })
  })

  it('ほかの種別の設定とは混ざらない', async () => {
    await setStandardLabels()
    const base = { organizationId: org.organizationId, integrationType: 'other_tracker', labels: ['other'] }
    await db.insert(issueRules).values([
      { ...base, id: createId(), ownerTeamId: null },
      { ...base, id: createId(), ownerTeamId: org.platformId },
    ])
    expect(await labelsOf('location')).toEqual(['triage'])
    await db.update(identityLocations).set({ ownerTeamId: org.platformId }).where(eq(identityLocations.id, org.locationId))
    expect(await labelsOf('location')).toEqual(['security', 'team:platform'])

    await saveTeam(org.platformId, [])
    expect(await db.select().from(issueRules).where(and(
      eq(issueRules.organizationId, org.organizationId), eq(issueRules.integrationType, 'other_tracker'),
    ))).toHaveLength(2)
  })

  it('チームを削除すると、その設定だけがなくなる', async () => {
    await setStandardLabels()
    await db.update(identityLocations).set({ ownerTeamId: org.platformId }).where(eq(identityLocations.id, org.locationId))
    await deleteTeam({ organizationId: org.organizationId, teamId: org.platformId, actor: org.actor })
    expect(await labelsOf('location')).toEqual(['triage'])
    expect((await getTeam(org.dataId)).integrations).toEqual([{ ...connection, labels: ['Security', 'team:data'] }])
  })

  describe('対象に付けるラベル', () => {
    it('設定がなければ付けない', async () => {
      expect(await labelsOf('credential')).toEqual([])
    })

    it.each(['credential', 'location'] as const)('%s のオーナーチームのラベルを使い、なければ既定のラベルを使う', async (type) => {
      const table = type === 'credential' ? identityCredentials : identityLocations
      const id = type === 'credential' ? org.credentialId : org.locationId

      await setStandardLabels()
      expect(await labelsOf(type)).toEqual(['triage'])

      await db.update(table).set({ ownerTeamId: org.platformId }).where(eq(table.id, id))
      expect(await labelsOf(type)).toEqual(['security', 'team:platform'])

      await saveTeam(org.platformId, [])
      expect(await labelsOf(type)).toEqual(['triage'])
    })

    it('ノートから複数のチームを引き継いでいれば、すべてのラベルを重複なく付ける', async () => {
      await setStandardLabels()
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
