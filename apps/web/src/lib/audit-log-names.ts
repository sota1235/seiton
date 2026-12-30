import { and, eq, inArray } from 'drizzle-orm'
import {
  credentialKeyTypes,
  db,
  identityCredentials,
  identityLocations,
  integrations,
  locationTypes,
  services,
  teams,
  users,
} from '@seiton/db'
import { collectAuditReferences, type AuditReferenceKind } from '@/lib/audit-log-format'
import { withApiTokenNames } from '@/lib/audit-log-token-names'

type AuditLogRow = {
  actorId?: string | null
  apiTokenId?: string | null
  resourceType?: string
  before?: unknown
  after?: unknown
}

type NamedRow = { id: string; name: string }

/** 種類ごとの表示名の引き方。どれも自組織の行だけを対象にする */
const NAME_LOADERS: Record<
  AuditReferenceKind,
  (organizationId: string, ids: string[]) => PromiseLike<NamedRow[]>
> = {
  user: (organizationId, ids) =>
    db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(and(eq(users.organizationId, organizationId), inArray(users.id, ids))),
  team: (organizationId, ids) =>
    db
      .select({ id: teams.id, name: teams.name })
      .from(teams)
      .where(and(eq(teams.organizationId, organizationId), inArray(teams.id, ids))),
  service: (organizationId, ids) =>
    db
      .select({ id: services.id, name: services.name })
      .from(services)
      .where(and(eq(services.organizationId, organizationId), inArray(services.id, ids))),
  keyType: (organizationId, ids) =>
    db
      .select({ id: credentialKeyTypes.id, name: credentialKeyTypes.name })
      .from(credentialKeyTypes)
      .innerJoin(services, eq(credentialKeyTypes.serviceId, services.id))
      .where(and(eq(services.organizationId, organizationId), inArray(credentialKeyTypes.id, ids))),
  locationType: (organizationId, ids) =>
    db
      .select({ id: locationTypes.id, name: locationTypes.name })
      .from(locationTypes)
      .innerJoin(services, eq(locationTypes.serviceId, services.id))
      .where(and(eq(services.organizationId, organizationId), inArray(locationTypes.id, ids))),
  location: async (organizationId, ids) => {
    const rows = await db
      .select({ id: identityLocations.id, name: identityLocations.name, identifier: identityLocations.identifier })
      .from(identityLocations)
      .where(and(eq(identityLocations.organizationId, organizationId), inArray(identityLocations.id, ids)))
    return rows.map((row) => ({ id: row.id, name: row.name ?? row.identifier }))
  },
  integration: (organizationId, ids) =>
    db
      .select({ id: integrations.id, name: integrations.displayName })
      .from(integrations)
      .where(and(eq(integrations.organizationId, organizationId), inArray(integrations.id, ids))),
  credential: async (organizationId, ids) => {
    const rows = await db
      .select({
        id: identityCredentials.id,
        name: identityCredentials.name,
        serviceName: services.name,
        keyTypeName: credentialKeyTypes.name,
      })
      .from(identityCredentials)
      .innerJoin(services, eq(identityCredentials.serviceId, services.id))
      .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))
      .where(and(eq(identityCredentials.organizationId, organizationId), inArray(identityCredentials.id, ids)))
    return rows.map((row) => ({ id: row.id, name: row.name ?? `${row.serviceName} / ${row.keyTypeName}` }))
  },
}

/**
 * 監査ログに、画面で読める名前を付けて返す。
 * - `actorName`: 操作した人の名前
 * - `apiTokenName`: 操作に使われた API トークンの名前
 * - `references`: before / after に含まれる ID と表示名の対応
 *
 * before / after は記録された値のまま返す。引けない ID（削除済みなど）は references に含めない
 */
export async function withAuditLogNames<T extends AuditLogRow>(organizationId: string, logs: T[]) {
  const referencesByLog = logs.map((log) =>
    collectAuditReferences({
      resourceType: log.resourceType,
      before: log.before as Record<string, unknown> | null,
      after: log.after as Record<string, unknown> | null,
    }),
  )

  const idsByKind = new Map<AuditReferenceKind, Set<string>>()
  const addId = (kind: AuditReferenceKind, id: string) => {
    const ids = idsByKind.get(kind) ?? new Set<string>()
    idsByKind.set(kind, ids.add(id))
  }
  for (const { kind, id } of referencesByLog.flat()) addId(kind, id)
  for (const { actorId } of logs) if (actorId) addId('user', actorId)

  const names = new Map<string, string>()
  const [logsWithTokenNames] = await Promise.all([
    withApiTokenNames(organizationId, logs),
    ...[...idsByKind].map(async ([kind, ids]) => {
      const rows = await NAME_LOADERS[kind](organizationId, [...ids])
      for (const row of rows) names.set(`${kind}:${row.id}`, row.name)
    }),
  ])

  return logsWithTokenNames.map((log, index) => ({
    ...log,
    actorName: logs[index]!.actorId ? (names.get(`user:${logs[index]!.actorId}`) ?? null) : null,
    references: Object.fromEntries(
      referencesByLog[index]!.flatMap(({ kind, id }) => {
        const name = names.get(`${kind}:${id}`)
        return name === undefined ? [] : [[id, name]]
      }),
    ) as Record<string, string>,
  }))
}
