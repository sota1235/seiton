import { createHash } from 'node:crypto'
import { eq, inArray } from 'drizzle-orm'
import { createId } from '@paralleldrive/cuid2'
import { DEMO_ORGANIZATION, DEMO_USER } from '@seiton/shared/demo'
import { DEFAULT_NOTE_TEMPLATE } from '@seiton/shared'
import { db } from '../../index'
import {
  auditLogs,
  credentialAdmins,
  credentialKeyTypes,
  identityCredentials,
  identityLocations,
  integrations,
  leakFindings,
  locationAdmins,
  locationTypes,
  nhiLinks,
  noteAdmins,
  noteCredentials,
  notes,
  noteTemplates,
  organizationAllowedDomains,
  organizationInvitations,
  organizations,
  scanLogEntries,
  scanLogs,
  servicePresets,
  services,
  teamMembers,
  teams,
  users,
} from '../../schema/index'
import { AUDIT_ACTIONS, RESOURCE_TYPES } from '../../audit-log-constants'
import { activatePreset } from '../../services/service-config-service'
import { syncManagedInventory } from '../../services/managed-inventory-service'
import {
  DEMO_CREDENTIALS,
  DEMO_INTEGRATIONS,
  DEMO_LEAK_REPOSITORY_HOST,
  DEMO_LEAKS,
  DEMO_LOCATIONS,
  DEMO_NOTES,
  DEMO_SERVICES,
  DEMO_TEAMS,
  DEMO_USERS,
  type DemoCredential,
  type DemoIntegration,
  type DemoLocation,
  type DemoNote,
} from './data'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

/** デモで接続や初期登録をしたことにする人 */
const OPERATOR_ID = 'demo-user-sato'

type AuditLogInsert = typeof auditLogs.$inferInsert

/**
 * 空の DB にデモの組織とデータを作る（docs/specs/spec-demo.md §4）。
 *
 * 組織が 1 つでもある DB では何もせずに失敗する。接続先を間違えて実行しても、
 * 実際のデータに架空のデータを混ぜないため。
 * マイグレーションとプリセットのシードは済んでいること
 */
export async function seedDemo(now: Date = new Date()): Promise<void> {
  const existing = await db.query.organizations.findFirst({ columns: { id: true } })
  if (existing) {
    throw new Error('[demo] 組織がすでにある DB には、デモデータを作れません')
  }

  const daysAgo = (days: number) => new Date(now.getTime() - days * DAY_MS)
  const optionalDaysAgo = (days: number | undefined) => (days === undefined ? null : daysAgo(days))
  const organizationId = DEMO_ORGANIZATION.id
  const base = daysAgo(220)

  await db.insert(organizations).values({ ...DEMO_ORGANIZATION, createdAt: base, updatedAt: base })
  await db.insert(users).values(DEMO_USERS.map((user) => ({ ...user, organizationId, createdAt: base, updatedAt: base })))

  // サービスの有効化は、組織ごとのタイプのコピーを伴うためサービス層に任せる
  const presets = await db
    .select({ id: servicePresets.id, name: servicePresets.name })
    .from(servicePresets)
    .where(inArray(servicePresets.name, [...DEMO_SERVICES]))
  for (const preset of presets) {
    await activatePreset(organizationId, preset.id, { actorType: 'user', actorId: OPERATOR_ID })
  }

  const serviceRows = await db
    .select({ id: services.id, name: services.name })
    .from(services)
    .where(eq(services.organizationId, organizationId))
  const serviceIds = new Map(serviceRows.map((row) => [row.name, row.id]))
  const allServiceIds = serviceRows.map((row) => row.id)
  const keyTypeRows = await db.select().from(credentialKeyTypes).where(inArray(credentialKeyTypes.serviceId, allServiceIds))
  const locationTypeRows = await db.select().from(locationTypes).where(inArray(locationTypes.serviceId, allServiceIds))

  const serviceIdOf = (name: string) => required(serviceIds.get(name), `サービス ${name}`)
  const keyTypeIdOf = (service: string, name: string) =>
    required(
      keyTypeRows.find((row) => row.serviceId === serviceIdOf(service) && row.name === name)?.id,
      `キータイプ ${service} / ${name}`,
    )
  const locationTypeIdOf = (service: string, key: string) =>
    required(
      locationTypeRows.find((row) => row.serviceId === serviceIdOf(service) && row.key === key)?.id,
      `Location のタイプ ${service} / ${key}`,
    )

  const integrationRows: readonly DemoIntegration[] = DEMO_INTEGRATIONS
  const locationRows: readonly DemoLocation[] = DEMO_LOCATIONS
  const noteRows: readonly DemoNote[] = DEMO_NOTES

  await db.transaction(async (tx) => {
    await tx.insert(organizationAllowedDomains).values({ id: createId(), organizationId, domain: 'example.com' })
    await tx.insert(organizationInvitations).values({
      id: createId(),
      organizationId,
      email: 'haru.watanabe@example.net',
      role: 'member',
      createdAt: daysAgo(1),
    })

    await tx.insert(teams).values(
      DEMO_TEAMS.map(({ id, name, description }) => ({ id, name, description, organizationId, createdAt: base, updatedAt: base })),
    )
    await tx.insert(teamMembers).values(
      DEMO_TEAMS.flatMap((team) => team.members.map((userId) => ({ id: createId(), teamId: team.id, userId }))),
    )

    await tx.insert(integrations).values(
      integrationRows.map((integration) => {
        const [latest] = integration.scanLogs
        const failed = latest?.status === 'failed'
        return {
          id: integration.id,
          organizationId,
          type: integration.type,
          status: integration.status,
          displayName: integration.displayName,
          config: integration.config,
          lastScannedAt: latest ? new Date(now.getTime() - latest.hoursAgo * HOUR_MS) : null,
          errorCount: failed ? 1 : 0,
          lastError: failed ? (latest.errorMessage ?? null) : null,
          createdAt: daysAgo(integration.createdDaysAgo),
        }
      }),
    )
    for (const integration of integrationRows) {
      for (const log of integration.scanLogs) {
        const scanLogId = createId()
        const startedAt = new Date(now.getTime() - log.hoursAgo * HOUR_MS)
        const total = (key: 'created' | 'updated' | 'deleted') =>
          log.summary.reduce((sum, item) => sum + (item[key] ?? 0), 0)
        await tx.insert(scanLogs).values({
          id: scanLogId,
          organizationId,
          integrationId: integration.id,
          status: log.status,
          trigger: log.trigger,
          // Location を作るリソースだけを数える（Credential だけのリソースは created を持たない）
          locationsFound: log.summary.reduce((sum, item) => sum + (item.created === undefined ? 0 : item.found), 0),
          locationsNew: total('created'),
          locationsUpdated: total('updated'),
          locationsDeleted: total('deleted'),
          summary: log.summary,
          errorMessage: log.errorMessage ?? null,
          startedAt,
          finishedAt: new Date(startedAt.getTime() + log.durationSeconds * 1000),
          createdAt: startedAt,
        })
        await tx.insert(scanLogEntries).values(
          log.entries.map((entry, index) => ({
            id: createId(),
            organizationId,
            scanLogId,
            sequence: index + 1,
            level: entry.level,
            message: entry.message,
            createdAt: new Date(startedAt.getTime() + index * 1000),
          })),
        )
      }
    }

    await tx.insert(identityLocations).values(
      locationRows.map((location) => ({
        id: location.id,
        organizationId,
        integrationId: location.integration ?? null,
        serviceId: serviceIdOf(location.service),
        typeId: locationTypeIdOf(location.service, location.type),
        identifier: location.identifier,
        path: location.path,
        note: location.note ?? null,
        archivedAt: optionalDaysAgo(location.archivedDaysAgo),
        firstDetectedAt: daysAgo(location.detectedDaysAgo),
        lastSeenAt: daysAgo(location.archivedDaysAgo ?? 0),
        createdAt: daysAgo(location.detectedDaysAgo),
        updatedAt: daysAgo(location.archivedDaysAgo ?? location.detectedDaysAgo),
      })),
    )

    await tx.insert(identityCredentials).values(
      DEMO_CREDENTIALS.map((credential) => ({
        id: credential.id,
        organizationId,
        serviceId: serviceIdOf(credential.service),
        keyTypeId: keyTypeIdOf(credential.service, credential.keyType),
        name: credential.name,
        purpose: credential.purpose,
        permissions: credential.permission ? { source: 'manual', freeText: credential.permission } : null,
        sensitivityLevel: credential.sensitivity,
        ownerUserId: credential.owner ?? null,
        ownerTeamId: credential.team ?? null,
        identifierHint: credential.hint,
        lastRotatedAt: optionalDaysAgo(credential.rotatedDaysAgo),
        lastUsedAt: optionalDaysAgo(credential.usedDaysAgo),
        rotationPeriodDays: credential.rotationPeriodDays ?? null,
        status: credential.status ?? 'active',
        sourceIntegrationId: credential.integration ?? null,
        issuerStatus: credential.issuerStatus ?? null,
        issuerExpiresAt: credential.issuerExpiresInDays === undefined ? null : daysAgo(-credential.issuerExpiresInDays),
        issuerMissingSince: optionalDaysAgo(credential.issuerMissingDaysAgo),
        issuerSyncedAt: credential.integration ? new Date(now.getTime() - 5 * HOUR_MS) : null,
        plannedAction: credential.revokeNote ? 'revoke' : null,
        plannedActionNote: credential.revokeNote ?? null,
        enrichedBy: OPERATOR_ID,
        enrichedAt: daysAgo(credential.createdDaysAgo),
        enrichmentSource: 'web',
        createdAt: daysAgo(credential.createdDaysAgo),
        updatedAt: daysAgo(credential.rotatedDaysAgo ?? credential.createdDaysAgo),
      })),
    )

    await tx.insert(nhiLinks).values(
      DEMO_CREDENTIALS.flatMap((credential) =>
        credential.locations.map((locationId) => ({ id: createId(), credentialId: credential.id, locationId })),
      ),
    )
    await tx.insert(credentialAdmins).values(
      DEMO_CREDENTIALS.flatMap((credential) =>
        (credential.admins ?? []).map((userId) => ({ id: createId(), credentialId: credential.id, userId })),
      ),
    )
    await tx.insert(locationAdmins).values(
      locationRows.flatMap((location) =>
        (location.admins ?? []).map((userId) => ({ id: createId(), locationId: location.id, userId })),
      ),
    )

    await tx.insert(notes).values(
      noteRows.map((note) => ({
        id: note.id,
        organizationId,
        title: note.title,
        description: note.description,
        body: note.body,
        category: note.category,
        status: note.status ?? 'active',
        ownerTeamId: note.team,
        createdBy: note.admins[0] ?? null,
        updatedBy: note.admins[0] ?? null,
        createdAt: daysAgo(note.createdDaysAgo),
        updatedAt: daysAgo(note.createdDaysAgo),
      })),
    )
    await tx.insert(noteAdmins).values(
      noteRows.flatMap((note) => note.admins.map((userId) => ({ id: createId(), noteId: note.id, userId }))),
    )
    await tx.insert(noteCredentials).values(
      DEMO_CREDENTIALS.flatMap((credential) =>
        credential.notes.map((noteId) => ({ id: createId(), noteId, credentialId: credential.id })),
      ),
    )
    await tx.insert(noteTemplates).values({
      id: createId(),
      organizationId,
      name: DEFAULT_NOTE_TEMPLATE.name,
      body: DEFAULT_NOTE_TEMPLATE.body,
      createdBy: OPERATOR_ID,
      updatedBy: OPERATOR_ID,
    })

    await tx.insert(leakFindings).values(
      DEMO_LEAKS.map((leak) => ({
        id: leak.id,
        organizationId,
        keyKind: 'aws_access_key' as const,
        identifier: leak.identifier,
        repository: leak.repository,
        repositoryHost: DEMO_LEAK_REPOSITORY_HOST,
        path: leak.path,
        pathHash: sha256(leak.path),
        line: leak.line,
        commitSha: sha256(leak.id).slice(0, 40),
        source: 'gitleaks' as const,
        firstDetectedAt: daysAgo(leak.detectedDaysAgo),
        lastDetectedAt: daysAgo(leak.detectedDaysAgo),
      })),
    )

    await tx.insert(auditLogs).values([
      ...DEMO_CREDENTIALS.flatMap((credential) => credentialHistory(credential, daysAgo)),
      ...noteRows.map((note) => ({
        ...humanActor(note.admins[0] ?? OPERATOR_ID),
        action: AUDIT_ACTIONS.NOTE_CREATE,
        resourceType: RESOURCE_TYPES.NOTE,
        resourceId: note.id,
        after: { title: note.title, category: note.category },
        createdAt: daysAgo(note.createdDaysAgo),
      })),
    ])
  })

  // 接続時に預かった認証情報の自動登録も、実際と同じ処理で作る
  for (const integration of integrationRows) {
    if (!isCredentialStored(integration)) continue
    await syncManagedInventory({
      organizationId,
      integrationId: integration.id,
      integrationType: integration.type,
      integrationDisplayName: integration.displayName,
      identifierHint: null,
      userId: OPERATOR_ID,
      userEmail: null,
      actor: { actorType: 'user', actorId: OPERATOR_ID },
    })
  }

  console.log(`[demo] デモデータを作りました（${DEMO_USER.email} として表示します）`)
}

/**
 * seiton に認証情報を預ける接続か。
 * AWS はロールで接続するため預からない。Google Cloud はキーレスの設定で作っている
 */
export function isCredentialStored(integration: Pick<DemoIntegration, 'type' | 'status'>): boolean {
  return integration.status === 'active' && integration.type !== 'aws' && integration.type !== 'gcp'
}

function required<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error(`[demo] ${label} がプリセットにありません`)
  return value
}

const sha256 = (value: string) => createHash('sha256').update(value, 'utf8').digest('hex')

const humanActor = (userId: string) => ({
  id: createId(),
  organizationId: DEMO_ORGANIZATION.id,
  actorType: 'user',
  actorId: userId,
})

/** Credential の履歴。登録・ローテーション・廃止予定・アーカイブの順に、実際の操作と同じ形で残す */
function credentialHistory(credential: DemoCredential, daysAgo: (days: number) => Date): AuditLogInsert[] {
  const operator = credential.owner ?? credential.admins?.[0] ?? OPERATOR_ID
  const entry = (action: string, days: number, before: unknown, after: unknown): AuditLogInsert => ({
    ...humanActor(operator),
    action,
    resourceType: RESOURCE_TYPES.IDENTITY_CREDENTIAL,
    resourceId: credential.id,
    before,
    after,
    createdAt: daysAgo(days),
  })

  const history = [entry(AUDIT_ACTIONS.CREDENTIAL_CREATE, credential.createdDaysAgo, null, { name: credential.name })]
  if (credential.rotatedDaysAgo !== undefined) {
    history.push(
      entry(
        AUDIT_ACTIONS.CREDENTIAL_UPDATE,
        credential.rotatedDaysAgo,
        { lastRotatedAt: daysAgo(credential.createdDaysAgo) },
        { lastRotatedAt: daysAgo(credential.rotatedDaysAgo) },
      ),
    )
  }
  if (credential.revokeNote) {
    history.push(
      entry(
        AUDIT_ACTIONS.CREDENTIAL_PLANNED_ACTION_UPDATE,
        7,
        { plannedAction: null, plannedActionNote: null },
        { plannedAction: 'revoke', plannedActionNote: credential.revokeNote },
      ),
    )
  }
  if (credential.status === 'archived') {
    history.push(entry(AUDIT_ACTIONS.CREDENTIAL_ARCHIVE, 25, { status: 'active' }, { status: 'archived' }))
  }
  return history
}
