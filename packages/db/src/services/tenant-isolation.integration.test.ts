import { beforeAll, describe, expect, it } from 'vitest'
import { createId } from '@paralleldrive/cuid2'
import { eq } from 'drizzle-orm'
import {
  addCredentialAdmin,
  addLocationAdmin,
  addNoteAdmin,
  addNoteCredentials,
  addTeamMember,
  applyCredentialSync,
  archiveCredential,
  auditLogs,
  createCredential,
  createManualLocation,
  createNote,
  credentialKeyTypes,
  credentialSyncRecords,
  db,
  deleteCustomKeyType,
  deleteCustomLocationType,
  deleteManualLocation,
  deleteNote,
  deleteNoteTemplate,
  deleteOnePasswordSyncTarget,
  deleteTeam,
  discardCreatedIntegration,
  disconnectIntegration,
  findActiveUserByEmail,
  getNoteDetail,
  getReplacementPreview,
  identityCredentials,
  identityLocations,
  integrations,
  issueRules,
  linkLocationToCredential,
  listNotes,
  listOnePasswordSyncTargets,
  locationTypes,
  nhiLinks,
  notes,
  noteTemplates,
  onepasswordSyncTargets,
  organizations,
  performEnrichment,
  previewCredentialSync,
  recordIntegrationCredentialUpdate,
  removeCredentialAdmin,
  removeLocationAdmin,
  renameIntegration,
  replaceCredential,
  resolveLocationType,
  restoreCredential,
  restoreManualLocation,
  services,
  setCredentialPlannedAction,
  saveDefaultIssueLabels,
  saveTeamIssueLabels,
  syncTeamsFromGitHub,
  teamBelongsToOrg,
  teams,
  undoCredentialReplacement,
  unlinkLocationFromCredential,
  updateCredential,
  updateLocation,
  updateNote,
  updateNoteTemplate,
  updateOnePasswordSyncTargetStatuses,
  updateTeam,
  userBelongsToOrg,
  users,
  usersBelongToOrg,
} from '../index'

/**
 * 組織の分離を実 DB で確かめる。
 * サービス層の単体テストは DB をモックしていて where 句の中身を検査できないため、
 * 「ほかの組織の ID を渡しても何も起きない」ことはここで守る。
 */

const SHARED_IDENTIFIER = 'SHARED_TOKEN'
const SHARED_TYPE_KEY = 'itest_shared_type'

async function setupOrg() {
  const ids = {
    organizationId: createId(),
    userId: createId(),
    removedUserId: createId(),
    teamId: createId(),
    serviceId: createId(),
    keyTypeId: createId(),
    typeId: createId(),
    credentialId: createId(),
    locationId: createId(),
    archivedLocationId: createId(),
    integrationId: createId(),
    issueIntegrationId: createId(),
    syncTargetId: createId(),
    noteId: createId(),
    templateId: createId(),
  }
  const { organizationId, serviceId, keyTypeId, typeId, integrationId } = ids
  await db.insert(organizations).values({ id: organizationId, name: 'itest' })
  await db.insert(users).values([
    { id: ids.userId, organizationId, email: `${ids.userId}@example.com`, name: 'itest', role: 'admin' },
    { id: ids.removedUserId, organizationId, email: `${ids.removedUserId}@example.com`, name: 'removed', removedAt: new Date() },
  ])
  await db.insert(teams).values({ id: ids.teamId, organizationId, name: 'Team' })
  await db.insert(services).values({ id: serviceId, organizationId, name: 'Svc' })
  await db.insert(credentialKeyTypes).values({ id: keyTypeId, serviceId, name: 'API Key' })
  await db.insert(locationTypes).values({ id: typeId, serviceId, name: 'Repository', key: SHARED_TYPE_KEY })
  await db.insert(identityCredentials).values({ id: ids.credentialId, organizationId, serviceId, keyTypeId, purpose: 'before' })
  await db.insert(identityLocations).values([
    { id: ids.locationId, organizationId, serviceId, typeId, identifier: SHARED_IDENTIFIER, path: '' },
    { id: ids.archivedLocationId, organizationId, serviceId, typeId, identifier: SHARED_IDENTIFIER, path: '', archivedAt: new Date() },
  ])
  await db.insert(integrations).values([
    { id: integrationId, organizationId, type: 'onepassword', displayName: '1Password', config: {} },
    { id: ids.issueIntegrationId, organizationId, type: 'github_issues', displayName: 'GitHub Issues', config: {} },
  ])
  await db.insert(onepasswordSyncTargets).values({
    id: ids.syncTargetId, organizationId, integrationId, vaultId: 'v', itemId: 'i', vaultName: 'Vault', itemTitle: 'Item',
  })
  await db.insert(notes).values({ id: ids.noteId, organizationId, title: 'Note' })
  await db.insert(noteTemplates).values({ id: ids.templateId, organizationId, name: 'Template', body: 'body' })
  return { ...ids, actor: { actorType: 'user', actorId: ids.userId } as const }
}

type Org = Awaited<ReturnType<typeof setupOrg>>

/** 組織が持つ行を丸ごと読む。操作の前後で比べ、何も変わっていないことを確かめる */
async function snapshot({ organizationId: org, serviceId }: Org) {
  return Promise.all([
    db.select().from(identityCredentials).where(eq(identityCredentials.organizationId, org)),
    db.select().from(identityLocations).where(eq(identityLocations.organizationId, org)).orderBy(identityLocations.id),
    db.select().from(credentialKeyTypes).where(eq(credentialKeyTypes.serviceId, serviceId)),
    db.select().from(locationTypes).where(eq(locationTypes.serviceId, serviceId)),
    db.select().from(teams).where(eq(teams.organizationId, org)),
    db.select().from(notes).where(eq(notes.organizationId, org)),
    db.select().from(noteTemplates).where(eq(noteTemplates.organizationId, org)),
    db.select().from(integrations).where(eq(integrations.organizationId, org)),
    db.select().from(issueRules).where(eq(issueRules.organizationId, org)),
    db.select().from(onepasswordSyncTargets).where(eq(onepasswordSyncTargets.organizationId, org)),
    db.select().from(auditLogs).where(eq(auditLogs.organizationId, org)),
  ])
}

describe('組織の分離（実 DB）', () => {
  let own: Org
  let other: Org

  beforeAll(async () => {
    own = await setupOrg()
    other = await setupOrg()
  })

  describe('ほかの組織の ID では操作できず、何も変わらない', () => {
    // 自分の組織の立場（actor・organizationId）で、対象だけをほかの組織の ID にする
    const base = () => ({ actor: own.actor, organizationId: own.organizationId })
    const requester = () => ({ userId: own.userId, role: 'admin' as const })
    const INHERIT_ALL = { locations: true, owners: true, purpose: true, sensitivity: true, notes: true }
    const noteBase = () => ({
      ...base(), noteId: other.noteId, requesterUserId: own.userId, requesterRole: 'admin' as const,
    })

    const operations: [string, () => Promise<unknown>][] = [
      ['updateCredential', () => updateCredential({ ...base(), credentialId: other.credentialId, updates: { purpose: 'x' } })],
      ['archiveCredential', () => archiveCredential({ ...base(), credentialId: other.credentialId })],
      ['restoreCredential', () => restoreCredential({ ...base(), credentialId: other.credentialId })],
      ['setCredentialPlannedAction', () => setCredentialPlannedAction({ ...base(), credentialId: other.credentialId, plannedAction: 'revoke' })],
      ['getReplacementPreview（古いキー）', () => getReplacementPreview({ ...base(), credentialId: other.credentialId, requester: requester() })],
      ['getReplacementPreview（新しいキー）', () => getReplacementPreview({ ...base(), credentialId: own.credentialId, successorId: other.credentialId, requester: requester() })],
      ['replaceCredential（古いキー）', () => replaceCredential({ ...base(), credentialId: other.credentialId, successor: { name: 'x' }, inherit: INHERIT_ALL, planRevoke: true, requester: requester() })],
      ['replaceCredential（新しいキー）', () => replaceCredential({ ...base(), credentialId: own.credentialId, successor: { id: other.credentialId }, inherit: INHERIT_ALL, planRevoke: true, requester: requester() })],
      ['undoCredentialReplacement', () => undoCredentialReplacement({ ...base(), credentialId: other.credentialId })],
      ['linkLocationToCredential（Credential）', () => linkLocationToCredential({ ...base(), credentialId: other.credentialId, locationId: own.locationId })],
      ['linkLocationToCredential（Location）', () => linkLocationToCredential({ ...base(), credentialId: own.credentialId, locationId: other.locationId })],
      ['unlinkLocationFromCredential', () => unlinkLocationFromCredential({ ...base(), credentialId: other.credentialId, locationId: other.locationId })],
      ['updateLocation', () => updateLocation({ ...base(), locationId: other.locationId, updates: { note: 'x' } })],
      ['updateLocation（名前だけ）', () => updateLocation({ ...base(), locationId: other.locationId, updates: { name: 'x' } })],
      ['deleteManualLocation', () => deleteManualLocation({ ...base(), locationId: other.locationId })],
      ['restoreManualLocation', () => restoreManualLocation({ ...base(), locationId: other.archivedLocationId })],
      ['addCredentialAdmin', () => addCredentialAdmin({ ...base(), credentialId: other.credentialId, userId: own.userId })],
      ['removeCredentialAdmin', () => removeCredentialAdmin({ ...base(), credentialId: other.credentialId, userId: own.userId })],
      ['addLocationAdmin', () => addLocationAdmin({ ...base(), locationId: other.locationId, userId: own.userId })],
      ['removeLocationAdmin', () => removeLocationAdmin({ ...base(), locationId: other.locationId, userId: own.userId })],
      ['deleteCustomKeyType', () => deleteCustomKeyType(own.organizationId, other.serviceId, other.keyTypeId, own.actor)],
      ['deleteCustomLocationType', () => deleteCustomLocationType(own.organizationId, other.serviceId, other.typeId, own.actor)],
      ['renameIntegration', () => renameIntegration({ ...base(), integrationId: other.integrationId, displayName: 'x' })],
      ['disconnectIntegration（データ保持）', () => disconnectIntegration({ ...base(), integrationId: other.integrationId, deleteAssociatedData: false, deleteCredential: async () => {} })],
      ['disconnectIntegration（関連データも削除）', () => disconnectIntegration({ ...base(), integrationId: other.integrationId, deleteAssociatedData: true, deleteCredential: async () => {} })],
      ['recordIntegrationCredentialUpdate', () => recordIntegrationCredentialUpdate({ ...base(), integrationId: other.integrationId, publicConfig: { appId: 'x' } })],
      ['updateOnePasswordSyncTargetStatuses（接続）', () => updateOnePasswordSyncTargetStatuses({ ...base(), integrationId: other.integrationId, updates: [{ id: other.syncTargetId, status: 'approved' }] })],
      ['updateOnePasswordSyncTargetStatuses（対象）', () => updateOnePasswordSyncTargetStatuses({ ...base(), integrationId: own.integrationId, updates: [{ id: other.syncTargetId, status: 'approved' }] })],
      ['deleteOnePasswordSyncTarget', () => deleteOnePasswordSyncTarget({ ...base(), integrationId: own.integrationId, targetId: other.syncTargetId })],
      ['saveDefaultIssueLabels', () => saveDefaultIssueLabels({ ...base(), integrationId: other.issueIntegrationId, labels: ['x'] })],
      ['saveTeamIssueLabels', () => saveTeamIssueLabels({ ...base(), teamId: other.teamId, role: 'admin', integrationType: 'github_issues', labels: ['x'] })],
      ['updateTeam', () => updateTeam({ ...base(), teamId: other.teamId, updates: { name: 'x' } })],
      ['deleteTeam', () => deleteTeam({ ...base(), teamId: other.teamId })],
      ['addTeamMember', () => addTeamMember({ ...base(), teamId: other.teamId, userId: own.userId })],
      ['updateNote', () => updateNote({ ...noteBase(), updates: { title: 'x' } })],
      ['deleteNote', () => deleteNote({ ...base(), noteId: other.noteId })],
      ['addNoteCredentials（ノート）', () => addNoteCredentials({ ...noteBase(), credentialIds: [own.credentialId] })],
      ['addNoteAdmin（ノート）', () => addNoteAdmin({ ...noteBase(), userId: own.userId })],
      ['updateNoteTemplate', () => updateNoteTemplate({ ...base(), templateId: other.templateId, updates: { name: 'x' }, updatedByUserId: own.userId })],
      ['deleteNoteTemplate', () => deleteNoteTemplate({ ...base(), templateId: other.templateId })],
    ]

    it.each(operations)('%s', async (_name, run) => {
      const before = await Promise.all([snapshot(own), snapshot(other)])

      await expect(run()).rejects.toMatchObject({ code: 'NOT_FOUND' })

      expect(await Promise.all([snapshot(own), snapshot(other)])).toEqual(before)
    })
  })

  describe('ほかの組織のチーム・ユーザー・サービス・Credential を、自分の組織の行に紐付けられない', () => {
    const base = () => ({ actor: own.actor, organizationId: own.organizationId })
    const credentialInput = () => ({
      ...base(), serviceId: own.serviceId, keyTypeId: own.keyTypeId, createdByUserId: own.userId,
    })

    const operations: [string, string, () => Promise<unknown>][] = [
      ['Credential の作成: サービス', 'TENANT_MISMATCH', () => createCredential({ ...credentialInput(), serviceId: other.serviceId, keyTypeId: other.keyTypeId })],
      ['Credential の作成: チーム', 'NOT_FOUND', () => createCredential({ ...credentialInput(), ownerTeamId: other.teamId })],
      ['Credential の作成: 管理者', 'INVALID_ADMIN', () => createCredential({ ...credentialInput(), adminUserIds: [own.userId, other.userId] })],
      ['Credential の作成: 組織から外した管理者', 'INVALID_ADMIN', () => createCredential({ ...credentialInput(), adminUserIds: [own.removedUserId] })],
      ['Credential の更新: サービス', 'TENANT_MISMATCH', () => updateCredential({ ...base(), credentialId: own.credentialId, updates: { serviceId: other.serviceId } })],
      ['Credential の更新: チーム', 'NOT_FOUND', () => updateCredential({ ...base(), credentialId: own.credentialId, updates: { ownerTeamId: other.teamId } })],
      ['Location の作成: サービス', 'TENANT_MISMATCH', () => createManualLocation({ ...base(), identifier: 'NEW', serviceId: other.serviceId, typeId: other.typeId, createdByUserId: own.userId })],
      ['Credential の管理者', 'NOT_FOUND', () => addCredentialAdmin({ ...base(), credentialId: own.credentialId, userId: other.userId })],
      ['Credential の管理者: 組織から外した人', 'NOT_FOUND', () => addCredentialAdmin({ ...base(), credentialId: own.credentialId, userId: own.removedUserId })],
      ['Location の管理者', 'NOT_FOUND', () => addLocationAdmin({ ...base(), locationId: own.locationId, userId: other.userId })],
      ['チームのメンバー', 'NOT_FOUND', () => addTeamMember({ ...base(), teamId: own.teamId, userId: other.userId })],
      ['ノートの作成: チーム', 'NOT_FOUND', () => createNote({ ...base(), title: 'New', ownerTeamId: other.teamId, createdByUserId: own.userId })],
      ['ノートの作成: Credential', 'NOT_FOUND', () => createNote({ ...base(), title: 'New', credentialIds: [other.credentialId], createdByUserId: own.userId })],
      ['ノートの Credential', 'NOT_FOUND', () => addNoteCredentials({ ...base(), noteId: own.noteId, requesterUserId: own.userId, requesterRole: 'admin', credentialIds: [other.credentialId] })],
      ['ノートの管理者', 'NOT_FOUND', () => addNoteAdmin({ ...base(), noteId: own.noteId, requesterUserId: own.userId, requesterRole: 'admin', userId: other.userId })],
      ['ノートのチーム', 'NOT_FOUND', () => updateNote({ ...base(), noteId: own.noteId, requesterUserId: own.userId, requesterRole: 'admin', updates: { ownerTeamId: other.teamId } })],
    ]

    it.each(operations)('%s は %s', async (_name, code, run) => {
      const before = await snapshot(own)

      await expect(run()).rejects.toMatchObject({ code })

      expect(await snapshot(own)).toEqual(before)
    })
  })

  it('作成の取り消しで、ほかの組織の接続は消えず、取り消したとも残らない', async () => {
    const before = await Promise.all([snapshot(own), snapshot(other)])

    await discardCreatedIntegration({
      integrationId: other.integrationId, organizationId: own.organizationId, actor: own.actor,
    })

    expect(await Promise.all([snapshot(own), snapshot(other)])).toEqual(before)
  })

  it('アーカイブ済みの Location には紐付けられない', async () => {
    await expect(linkLocationToCredential({
      actor: own.actor,
      organizationId: own.organizationId,
      credentialId: own.credentialId,
      locationId: own.archivedLocationId,
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('在籍の確認は、自分の組織に今いるユーザーとチームだけを通す', async () => {
    const org = own.organizationId
    expect(await userBelongsToOrg(own.userId, org)).toBe(true)
    expect(await userBelongsToOrg(other.userId, org)).toBe(false)
    expect(await userBelongsToOrg(own.removedUserId, org)).toBe(false)
    expect(await usersBelongToOrg([own.userId], org)).toBe(true)
    expect(await usersBelongToOrg([own.userId, other.userId], org)).toBe(false)
    expect(await usersBelongToOrg([own.userId, own.removedUserId], org)).toBe(false)
    expect(await teamBelongsToOrg(own.teamId, org)).toBe(true)
    expect(await teamBelongsToOrg(other.teamId, org)).toBe(false)
  })

  it('一覧と詳細に、ほかの組織の行が混ざらない', async () => {
    const listed = await listNotes({ organizationId: own.organizationId, status: 'all' })
    expect(listed.notes.map((note) => note.id)).toEqual([own.noteId])
    // 同じ語で検索しても、ほかの組織のノートには一致しない
    const searched = await listNotes({ organizationId: own.organizationId, q: 'Note' })
    expect(searched.notes.map((note) => note.id)).toEqual([own.noteId])
    await expect(getNoteDetail(other.noteId, own.organizationId)).rejects.toMatchObject({ code: 'NOT_FOUND' })

    const targets = await listOnePasswordSyncTargets({ organizationId: own.organizationId, integrationId: own.integrationId })
    expect(targets.map((target) => target.id)).toEqual([own.syncTargetId])
    await expect(
      listOnePasswordSyncTargets({ organizationId: own.organizationId, integrationId: other.integrationId }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('GitHub からの同期は、ほかの組織に同じ名前のチームがあっても作成する', async () => {
    const [existing, onlyInOther] = [createId(), createId()]
    await db.insert(teams).values([
      { id: createId(), organizationId: own.organizationId, name: existing },
      { id: createId(), organizationId: other.organizationId, name: onlyInOther },
    ])

    const result = await syncTeamsFromGitHub({
      actor: own.actor,
      organizationId: own.organizationId,
      mode: 'all',
      gitHubTeams: [existing, onlyInOther].map((name) => ({ name, description: null })),
    })

    expect(result).toMatchObject({ skippedTeams: [existing], createdTeams: [{ name: onlyInOther }] })
    const created = await db.select().from(teams).where(eq(teams.id, result.createdTeams[0]!.id))
    expect(created).toMatchObject([{ organizationId: own.organizationId, name: onlyInOther }])
  })

  it('拡張の同期は、ほかの組織に同じ source と ID の記録があっても、自分の組織の分だけを読み書きする', async () => {
    const candidate = {
      externalId: 'Workspace/Bot', displayName: 'Bot', keyTypeName: 'API Key', identifierHint: 'ab12', configUrl: null,
    }
    const input = (org: Org, candidates = [candidate]) => ({
      organizationId: org.organizationId, servicePresetName: 'Svc', source: 'itest', candidates,
    })
    const sync = (org: Org, candidates = [candidate]) =>
      applyCredentialSync({
        ...input(org, candidates), actor: org.actor, adapterVersion: 1, approvedExternalIds: candidates.map((c) => c.externalId),
      })
    const records = (org: Org) =>
      db.select().from(credentialSyncRecords).where(eq(credentialSyncRecords.organizationId, org.organizationId))

    await sync(other)
    const before = [await snapshot(other), await records(other)]

    // ほかの組織の Credential は、同期済みとも重複の疑いとも見なさない
    expect((await previewCredentialSync(input(own))).items).toMatchObject([{ disposition: 'create', existingCredentialId: null }])
    expect(await sync(own)).toMatchObject({ created: 1 })
    // 自分の組織のページから消えても、ほかの組織の記録は「消失」にしない
    expect(await sync(own, [])).toMatchObject({ disappeared: 1 })

    expect([await snapshot(other), await records(other)]).toEqual(before)
  })

  it('同じキーの Location タイプは、自分の組織の有効なサービスのものだけを返す', async () => {
    expect(await resolveLocationType(own.organizationId, SHARED_TYPE_KEY)).toEqual({ serviceId: own.serviceId, typeId: own.typeId })
    expect(await resolveLocationType(other.organizationId, SHARED_TYPE_KEY)).toEqual({ serviceId: other.serviceId, typeId: other.typeId })

    await db.update(services).set({ isActive: false }).where(eq(services.id, own.serviceId))
    try {
      expect(await resolveLocationType(own.organizationId, SHARED_TYPE_KEY)).toBeNull()
    } finally {
      await db.update(services).set({ isActive: true }).where(eq(services.id, own.serviceId))
    }
  })

  it('Enrichment は、ほかの組織やアーカイブ済みの同じ識別子の Location に紐付けない', async () => {
    const result = await performEnrichment({
      actor: own.actor,
      organizationId: own.organizationId,
      locationId: own.locationId,
      enrichment: { serviceId: own.serviceId, keyTypeId: own.keyTypeId },
      createdByUserId: own.userId,
      enrichmentSource: 'web',
    })

    const links = await db.select().from(nhiLinks).where(eq(nhiLinks.credentialId, result.credential.id))
    expect(links.map((link) => link.locationId)).toEqual([own.locationId])

    await expect(performEnrichment({
      actor: own.actor,
      organizationId: own.organizationId,
      locationId: other.locationId,
      enrichment: { serviceId: own.serviceId, keyTypeId: own.keyTypeId },
      createdByUserId: own.userId,
      enrichmentSource: 'web',
    })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('Enrichment で一緒に紐付ける Location を選んだときは、選んだものだけに紐付ける', async () => {
    const identifier = `ENRICH_${createId()}`
    const [primary, checked, unchecked, archived, otherOrg, otherIdentifier] =
      Array.from({ length: 6 }, () => createId()) as [string, string, string, string, string, string]
    const row = (org: Org, id: string) => ({
      id, organizationId: org.organizationId, serviceId: org.serviceId, typeId: org.typeId, identifier, path: id,
    })
    // 同じ識別子の行は、検出元か種別が違えば並べて置ける
    const anotherTypeId = createId()
    await db.insert(locationTypes).values({ id: anotherTypeId, serviceId: own.serviceId, name: 'Environment' })
    await db.insert(identityLocations).values([
      row(own, primary),
      { ...row(own, checked), integrationId: own.integrationId },
      { ...row(own, unchecked), integrationId: own.integrationId, typeId: anotherTypeId },
      { ...row(own, archived), archivedAt: new Date() },
      { ...row(own, otherIdentifier), identifier: `${identifier}_OTHER` },
      row(other, otherOrg),
    ])
    const enrich = async (additionalLocationIds?: string[]) => {
      const result = await performEnrichment({
        actor: own.actor,
        organizationId: own.organizationId,
        locationId: primary,
        additionalLocationIds,
        enrichment: { serviceId: own.serviceId, keyTypeId: own.keyTypeId },
        createdByUserId: own.userId,
        enrichmentSource: 'slack',
      })
      const links = await db.select().from(nhiLinks).where(eq(nhiLinks.credentialId, result.credential.id))
      expect(result.linkedLocationCount).toBe(links.length)
      return links.map((link) => link.locationId).sort()
    }

    expect(await enrich([checked, archived, otherOrg, otherIdentifier])).toEqual([primary, checked].sort())
    expect(await enrich([])).toEqual([primary])
    // 指定しなければ、同じ識別子のすべてに紐付ける（web からの登録）
    expect(await enrich()).toEqual([primary, checked, unchecked].sort())
  })

  it('未紐付けだけを対象にする Enrichment は、紐付け済みの Location に二重に登録しない', async () => {
    const identifier = `ENRICH_${createId()}`
    const [primary, sameIdentifier] = [createId(), createId()]
    const row = { organizationId: own.organizationId, serviceId: own.serviceId, typeId: own.typeId, identifier }
    await db.insert(identityLocations).values([
      { ...row, id: primary, path: primary },
      { ...row, id: sameIdentifier, path: sameIdentifier, integrationId: own.integrationId },
    ])
    const enrich = (locationId: string, additionalLocationIds: string[]) =>
      performEnrichment({
        actor: own.actor,
        organizationId: own.organizationId,
        locationId,
        additionalLocationIds,
        enrichment: { serviceId: own.serviceId, keyTypeId: own.keyTypeId },
        createdByUserId: own.userId,
        enrichmentSource: 'slack',
        onlyUnlinked: true,
      })

    // 同時に回答しても、登録できるのは 1 人だけ
    const results = await Promise.allSettled([enrich(primary, []), enrich(primary, [])])
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({ reason: { code: 'ALREADY_LINKED' } })

    // 一緒に選んだ Location がすでに紐付いていれば、それだけを外す
    expect(await enrich(sameIdentifier, [primary])).toMatchObject({ linkedLocationCount: 1 })
    expect(await db.select().from(nhiLinks).where(eq(nhiLinks.locationId, primary))).toHaveLength(1)

    await db.update(identityLocations).set({ archivedAt: new Date() }).where(eq(identityLocations.id, primary))
    await expect(enrich(primary, [])).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('findActiveUserByEmail は、大文字小文字を無視して在籍中のユーザーだけを返す', async () => {
    const email = `Slack.${createId()}@example.com`
    const [removed, active] = [createId(), createId()]
    await db.insert(users).values([
      { id: removed, organizationId: other.organizationId, email, name: '元メンバー', removedAt: new Date() },
      { id: active, organizationId: own.organizationId, email, name: 'メンバー' },
    ])

    expect(await findActiveUserByEmail(email.toLowerCase())).toEqual({ id: active, organizationId: own.organizationId })

    await db.update(users).set({ removedAt: new Date() }).where(eq(users.id, active))
    expect(await findActiveUserByEmail(email)).toBeNull()
  })
})
