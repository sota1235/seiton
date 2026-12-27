import { beforeEach, describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { and, eq } from 'drizzle-orm'
import {
  auditLogs,
  beginIssueLink,
  completeIssueLink,
  credentialKeyTypes,
  db,
  discardCreatingIssueLink,
  endIssueLinksForIntegrationInTx,
  findActiveIssueLink,
  findResolvedIssueLinkIds,
  findIssueIntegration,
  getIssueTasksForSubject,
  identityCredentials,
  identityLocations,
  integrations,
  issueLinks,
  listOpenIssueLinks,
  listScanTargets,
  locationTypes,
  organizations,
  services,
  unlinkIssue,
  users,
} from '../index'

/** 部分一意インデックス・外部キー・行ロックが要なので、実 DB で確かめる */

type Org = {
  organizationId: string
  integrationId: string
  actor: { actorType: 'user'; actorId: string }
  credentialId: string
  locationId: string
}

async function setupOrg(): Promise<Org> {
  const id = createId()
  const organizationId = `org-${id}`.slice(0, 36)
  const [userId, integrationId, serviceId, keyTypeId, typeId, credentialId, locationId] = Array.from(
    { length: 7 },
    () => createId(),
  ) as [string, string, string, string, string, string, string]
  await db.insert(organizations).values({ id: organizationId, name: 'itest', domain: `${id}.example.com` })
  await db.insert(users).values({ id: userId, organizationId, email: `${id}@example.com`, name: 'itest' })
  await db.insert(integrations).values({
    id: integrationId,
    organizationId,
    type: 'github_issues',
    displayName: 'GitHub Issues',
    config: { issueRepository: 'my-org/tasks' },
  })
  await db.insert(services).values({ id: serviceId, organizationId, name: 'Svc' })
  await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'API Key' })
  await db.insert(locationTypes).values({ id: typeId, serviceId, name: 'Repository' })
  await db.insert(identityCredentials).values({ id: credentialId, organizationId, serviceId, keyTypeId, plannedAction: 'revoke' })
  await db.insert(identityLocations).values({
    id: locationId,
    organizationId,
    serviceId,
    typeId,
    identifier: 'TOKEN',
    path: 'my-org/app',
  })
  return { organizationId, integrationId, actor: { actorType: 'user', actorId: userId }, credentialId, locationId }
}

const issue = {
  number: 12,
  nodeId: 'I_12',
  url: 'https://github.com/my-org/tasks/issues/12',
  updatedAt: new Date('2026-12-01T00:00:00Z'),
}

describe('issue-link-service（実 DB）', () => {
  let org: Org
  beforeEach(async () => {
    org = await setupOrg()
  })

  const begin = (overrides: Partial<Parameters<typeof beginIssueLink>[0]> = {}) =>
    beginIssueLink({
      organizationId: org.organizationId,
      integrationId: org.integrationId,
      subject: { type: 'credential', id: org.credentialId },
      container: 'my-org/tasks',
      actor: org.actor,
      ...overrides,
    })

  const complete = (linkId: string) =>
    completeIssueLink({ organizationId: org.organizationId, linkId, issue, actor: org.actor })

  const disconnect = () =>
    db.transaction(async (tx) => {
      await tx.update(integrations).set({ status: 'disconnected' }).where(eq(integrations.id, org.integrationId))
      await endIssueLinksForIntegrationInTx(tx, { ...org })
    })

  const audits = (resourceId: string) =>
    db.select().from(auditLogs).where(and(
      eq(auditLogs.organizationId, org.organizationId),
      eq(auditLogs.resourceId, resourceId),
    ))

  it('作成が終わるまでは一覧に出さず、終わったら出して対象の監査ログに残す', async () => {
    const { id } = await begin()
    expect(await listOpenIssueLinks(org.organizationId)).toEqual([])

    await complete(id)
    expect(await listOpenIssueLinks(org.organizationId)).toEqual([
      { id, subjectType: 'credential', subjectId: org.credentialId, number: '12', url: issue.url, status: 'open', assignee: null },
    ])
    expect(await audits(org.credentialId)).toMatchObject([
      { action: 'issue_link.create', after: { issue: 'my-org/tasks#12' } },
    ])
  })

  it('同時に押されても、同じ対象の紐付けは 1 件しかできない', async () => {
    const results = await Promise.allSettled([begin(), begin(), begin()])
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    for (const result of results) {
      if (result.status === 'rejected') expect(result.reason).toMatchObject({ code: 'ALREADY_LINKED' })
    }
  })

  it('ほかの組織の対象・接続・紐付けは使えない', async () => {
    const other = await setupOrg()
    await expect(begin({ subject: { type: 'credential', id: other.credentialId } })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(begin({ subject: { type: 'location', id: other.locationId } })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(begin({ integrationId: other.integrationId })).rejects.toMatchObject({ code: 'NOT_CONNECTED' })

    const { id } = await begin()
    await complete(id)
    await expect(
      unlinkIssue({ organizationId: other.organizationId, linkId: id, actor: other.actor }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await listOpenIssueLinks(other.organizationId)).toEqual([])
    expect(await findActiveIssueLink(other.organizationId, { type: 'credential', id: org.credentialId })).toBeUndefined()
  })

  it('紐付けを外すと、同じ対象から作り直せる', async () => {
    const first = await begin({ subject: { type: 'location', id: org.locationId } })
    await complete(first.id)
    await unlinkIssue({ organizationId: org.organizationId, linkId: first.id, actor: org.actor })

    expect(await listOpenIssueLinks(org.organizationId)).toEqual([])
    const second = await begin({ subject: { type: 'location', id: org.locationId } })
    expect(second.id).not.toBe(first.id)
    // 2 回は外せない
    await expect(
      unlinkIssue({ organizationId: org.organizationId, linkId: first.id, actor: org.actor }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('discard が消すのは creating の行だけで、作成済みの紐付けは残る', async () => {
    const { id } = await begin()
    await complete(id)
    await discardCreatingIssueLink(org.organizationId, id)
    expect(await listOpenIssueLinks(org.organizationId)).toHaveLength(1)
  })

  it('切断すると紐付けを終え、作成中だったものも、どの Issue だったかは残す', async () => {
    const { id } = await begin()
    await disconnect()
    await complete(id)

    expect(await listOpenIssueLinks(org.organizationId)).toEqual([])
    const [row] = await db.select().from(issueLinks).where(eq(issueLinks.id, id))
    expect(row).toMatchObject({ endReason: 'disconnected', externalId: '12' })
    expect(await findIssueIntegration(org.organizationId)).toBeUndefined()
    await expect(begin()).rejects.toMatchObject({ code: 'NOT_CONNECTED' })
  })

  it('対象を削除しても紐付けの行は残り、対象だけが外れる', async () => {
    const { id } = await begin()
    await complete(id)
    await db.delete(identityCredentials).where(eq(identityCredentials.id, org.credentialId))
    const [row] = await db.select().from(issueLinks).where(eq(issueLinks.id, id))
    expect(row).toMatchObject({ subjectType: 'credential', credentialId: null, endedAt: null })
    expect(await listOpenIssueLinks(org.organizationId)).toEqual([])
  })

  it('Issue 用の接続は 1 組織に 1 つで、切断すれば接続し直せる', async () => {
    const values = { organizationId: org.organizationId, type: 'github_issues', displayName: 'x', config: {} }
    await expect(db.insert(integrations).values({ ...values, id: createId() })).rejects.toThrow()
    await disconnect()
    await db.insert(integrations).values({ ...values, id: createId() })
  })

  it('Issue 用の接続は定期スキャンの対象にならない', async () => {
    const targets = await listScanTargets()
    expect(targets.map((target) => target.integrationId)).not.toContain(org.integrationId)
  })

  it('解消したものだけを返し、note_unattached しか残っていないものは解消とみなす', async () => {
    const credentialLink = await begin()
    const locationLink = await begin({ subject: { type: 'location', id: org.locationId } })
    const links = await db.select().from(issueLinks).where(eq(issueLinks.organizationId, org.organizationId))
    expect(await findResolvedIssueLinkIds(org.organizationId, links)).toEqual(new Set())

    await db.update(identityCredentials).set({ plannedAction: null }).where(eq(identityCredentials.id, org.credentialId))
    const resolved = await findResolvedIssueLinkIds(org.organizationId, links)
    expect(resolved).toEqual(new Set([credentialLink.id]))
    expect(resolved.has(locationLink.id)).toBe(false)
  })

  it('対象のタスクだけを返し、note_unattached は数えない', async () => {
    const tasks = await getIssueTasksForSubject(org.organizationId, { type: 'credential', id: org.credentialId })
    expect(tasks.map((task) => task.taskType)).toEqual(['revoke_pending'])
    const locationTasks = await getIssueTasksForSubject(org.organizationId, { type: 'location', id: org.locationId })
    expect(locationTasks.map((task) => task.taskType)).toEqual(['unlinked'])
  })
})
