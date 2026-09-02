import { and, eq, isNull, ne, sql, lte, inArray, notInArray } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { db, identityLocations, identityCredentials, nhiLinks, locationAdmins, credentialAdmins, teamMembers, services, credentialKeyTypes, locationTypes, noteCredentials, notes, integrations } from '@seiton/db'

export type UnlinkedTask = {
  taskType: 'unlinked'
  locationId: string
  identifier: string
  serviceName: string
  typeName: string
  path: string
  firstDetectedAt: Date
}

export type RotationDueTask = {
  taskType: 'rotation_due'
  credentialId: string
  serviceName: string
  keyTypeName: string
  lastRotatedAt: Date | null
  rotationPeriodDays: number
  createdAt: Date
}

export type NoteUnattachedTask = {
  taskType: 'note_unattached'
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  createdAt: Date
}

export type TaskItem =
  | UnlinkedTask
  | RotationDueTask
  | NoteUnattachedTask
  | RevokePendingTask
  | IssuerDeadTask
  | IssuerMissingTask
  | LinksAllDeadTask
  | DeadKeyDeployedTask
  | IntegrationDisconnectedTask
  | ArchivedButPresentTask

function unlinkedConditions(organizationId: string, userId?: string): SQL[] {
  const conditions = [
    eq(identityLocations.organizationId, organizationId),
    isNull(identityLocations.archivedAt),
    isNull(nhiLinks.id),
  ]

  if (userId) {
    const myLocationIds = db
      .select({ locationId: locationAdmins.locationId })
      .from(locationAdmins)
      .where(eq(locationAdmins.userId, userId))
    conditions.push(inArray(identityLocations.id, myLocationIds))
  }

  return conditions
}

export async function getUnlinkedTasks(organizationId: string, userId?: string): Promise<UnlinkedTask[]> {
  const rows = await db
    .select({
      locationId: identityLocations.id,
      identifier: identityLocations.identifier,
      serviceName: services.name,
      typeName: locationTypes.name,
      path: identityLocations.path,
      firstDetectedAt: identityLocations.firstDetectedAt,
    })
    .from(identityLocations)
    .innerJoin(services, eq(identityLocations.serviceId, services.id))
    .innerJoin(locationTypes, eq(identityLocations.typeId, locationTypes.id))
    .leftJoin(nhiLinks, eq(identityLocations.id, nhiLinks.locationId))
    .where(and(...unlinkedConditions(organizationId, userId)))

  return rows.map((row) => ({
    taskType: 'unlinked' as const,
    locationId: row.locationId,
    identifier: row.identifier,
    serviceName: row.serviceName,
    typeName: row.typeName,
    path: row.path,
    firstDetectedAt: row.firstDetectedAt,
  }))
}

export async function countUnlinkedTasks(organizationId: string, userId?: string): Promise<number> {
  // services / locationTypes は表示列のためだけの JOIN（FK は NOT NULL）なので件数取得では省く
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(identityLocations)
    .leftJoin(nhiLinks, eq(identityLocations.id, nhiLinks.locationId))
    .where(and(...unlinkedConditions(organizationId, userId)))
  return rows[0]?.count ?? 0
}

// myTask フィルタで管理者クエリとチームクエリを結合する際の credentialId 重複排除
export function mergeByCredentialId<T extends { credentialId: string }>(rowGroups: T[][]): T[] {
  const seen = new Set<string>()
  const merged: T[] = []
  for (const row of rowGroups.flat()) {
    if (!seen.has(row.credentialId)) {
      seen.add(row.credentialId)
      merged.push(row)
    }
  }
  return merged
}

/**
 * Credential 系タスクの共通クエリ実行。
 * userId 指定時（myTask フィルタ）は OR を避けるため（.claude/rules/sql-no-or-clause.md）、
 * 管理者フィルタとチームフィルタを個別クエリで実行し credentialId で重複排除して結合する。
 * 「自分のタスク」の所有権ルールはこの関数だけが持つ。
 */
export async function queryCredentialTaskRows<Row extends { credentialId: string }>(
  buildQuery: (conditions: SQL[]) => PromiseLike<Row[]>,
  baseConditions: SQL[],
  userId?: string,
): Promise<Row[]> {
  if (!userId) {
    return await buildQuery(baseConditions)
  }

  const [byAdmin, byTeam] = await Promise.all([
    // 管理者フィルタ: credential_admins に自分がいる
    buildQuery([
      ...baseConditions,
      inArray(
        identityCredentials.id,
        db.select({ credentialId: credentialAdmins.credentialId })
          .from(credentialAdmins)
          .where(eq(credentialAdmins.userId, userId)),
      ),
    ]),
    // チームフィルタ: 自分のチームがオーナーチーム
    buildQuery([
      ...baseConditions,
      inArray(
        identityCredentials.ownerTeamId,
        db.select({ teamId: teamMembers.teamId })
          .from(teamMembers)
          .where(eq(teamMembers.userId, userId)),
      ),
    ]),
  ])

  return mergeByCredentialId([byAdmin, byTeam])
}

// Credential 系タスクの件数取得。base 条件は identityCredentials の列しか参照しないため
// 表示列用の services / credentialKeyTypes JOIN（FK は NOT NULL）を省く
async function countCredentialTasks(baseConditions: SQL[], userId?: string): Promise<number> {
  if (!userId) {
    const rows = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(identityCredentials)
      .where(and(...baseConditions))
    return rows[0]?.count ?? 0
  }

  // myTask は 2 クエリ間の重複排除が必要なため id のみ取得して JS で数える
  const rows = await queryCredentialTaskRows(
    (conditions) => db
      .select({ credentialId: identityCredentials.id })
      .from(identityCredentials)
      .where(and(...conditions)),
    baseConditions,
    userId,
  )
  return rows.length
}

export function countRotationDueTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(rotationDueBaseConditions(organizationId), userId)
}

export function countNoteUnattachedTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(noteUnattachedBaseConditions(organizationId), userId)
}

const rotationDueSelectFields = {
  credentialId: identityCredentials.id,
  serviceName: services.name,
  keyTypeName: credentialKeyTypes.name,
  lastRotatedAt: identityCredentials.lastRotatedAt,
  rotationPeriodDays: identityCredentials.rotationPeriodDays,
  createdAt: identityCredentials.createdAt,
}

function rotationDueBaseConditions(organizationId: string): SQL[] {
  return [
    eq(identityCredentials.organizationId, organizationId),
    eq(identityCredentials.status, 'active'),
    sql`${identityCredentials.rotationPeriodDays} IS NOT NULL`,
    lte(
      sql`COALESCE(${identityCredentials.lastRotatedAt}, ${identityCredentials.createdAt}) + (${identityCredentials.rotationPeriodDays} || ' days')::interval`,
      sql`NOW()`,
    ),
  ]
}

export function toRotationDueTask(row: {
  credentialId: string
  serviceName: string
  keyTypeName: string
  lastRotatedAt: Date | null
  rotationPeriodDays: number | null
  createdAt: Date
}): RotationDueTask {
  return {
    taskType: 'rotation_due' as const,
    credentialId: row.credentialId,
    serviceName: row.serviceName,
    keyTypeName: row.keyTypeName,
    lastRotatedAt: row.lastRotatedAt,
    rotationPeriodDays: row.rotationPeriodDays!,
    createdAt: row.createdAt,
  }
}

export async function getRotationDueTasks(organizationId: string, userId?: string): Promise<RotationDueTask[]> {
  const rows = await queryCredentialTaskRows(
    (conditions) => db
      .select(rotationDueSelectFields)
      .from(identityCredentials)
      .innerJoin(services, eq(identityCredentials.serviceId, services.id))
      .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))
      .where(and(...conditions)),
    rotationDueBaseConditions(organizationId),
    userId,
  )
  return rows.map(toRotationDueTask)
}

const noteUnattachedSelectFields = {
  credentialId: identityCredentials.id,
  serviceName: services.name,
  keyTypeName: credentialKeyTypes.name,
  identifierHint: identityCredentials.identifierHint,
  createdAt: identityCredentials.createdAt,
}

function noteUnattachedBaseConditions(organizationId: string): SQL[] {
  return [
    eq(identityCredentials.organizationId, organizationId),
    eq(identityCredentials.status, 'active'),
    // active なノートに 1 つも紐付いていない Credential を対象とする
    // （archived ノートのみに所属している場合も未紐付けとして扱う）
    notInArray(
      identityCredentials.id,
      db
        .select({ credentialId: noteCredentials.credentialId })
        .from(noteCredentials)
        .innerJoin(notes, and(
          eq(noteCredentials.noteId, notes.id),
          eq(notes.organizationId, organizationId),
          eq(notes.status, 'active'),
        )),
    ),
  ]
}

export function toNoteUnattachedTask(row: {
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  createdAt: Date
}): NoteUnattachedTask {
  return {
    taskType: 'note_unattached' as const,
    credentialId: row.credentialId,
    serviceName: row.serviceName,
    keyTypeName: row.keyTypeName,
    identifierHint: row.identifierHint,
    createdAt: row.createdAt,
  }
}

export async function getNoteUnattachedTasks(organizationId: string, userId?: string): Promise<NoteUnattachedTask[]> {
  const rows = await queryCredentialTaskRows(
    (conditions) => db
      .select(noteUnattachedSelectFields)
      .from(identityCredentials)
      .innerJoin(services, eq(identityCredentials.serviceId, services.id))
      .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))
      .where(and(...conditions)),
    noteUnattachedBaseConditions(organizationId),
    userId,
  )
  return rows.map(toNoteUnattachedTask)
}

// ──────────────────────────────────────────────────────────────
// spec-inventory-lifecycle.md §5 の要対応タスク（すべて導出。状態は保存しない）
// ──────────────────────────────────────────────────────────────

export type RevokePendingTask = {
  taskType: 'revoke_pending'
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  createdAt: Date
}

export type IssuerDeadTask = {
  taskType: 'issuer_dead'
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  issuerStatus: string | null
  activeLocationCount: number
}

export type IssuerMissingTask = {
  taskType: 'issuer_missing'
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  issuerMissingSince: Date | null
}

export type LinksAllDeadTask = {
  taskType: 'links_all_dead'
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  createdAt: Date
}

export type DeadKeyDeployedTask = {
  taskType: 'dead_key_deployed'
  locationId: string
  identifier: string
  serviceName: string
  typeName: string
  path: string
}

/** 発行元の状態が「生きている」とみなせるか。NULL（未取得・手動管理）は生きている扱い */
const issuerAliveSql = sql`COALESCE(${identityCredentials.issuerStatus}, 'active') = 'active'`
/** 発行元の状態が失効系か（NULL は含まない） */
const issuerDeadSql = sql`${identityCredentials.issuerStatus} IS NOT NULL AND ${identityCredentials.issuerStatus} <> 'active'`
/**
 * 発行元に「存在する」とみなせるか = 失効していない かつ 一覧から消えていない。
 * 状態が取れないクラス（issuer_status が常に NULL）では issuer_missing_since だけが判定材料になる
 */
const issuerPresentSql = sql`(${issuerAliveSql}) AND ${identityCredentials.issuerMissingSince} IS NULL`

// #1 廃止予定: 宣言済みだが発行元にまだ存在する（失効作業の督促）。
// 発行元で失効または消失が確認されると条件が自動的に偽になり、issuer_dead / issuer_missing に引き継がれる
function revokePendingBaseConditions(organizationId: string): SQL[] {
  return [
    eq(identityCredentials.organizationId, organizationId),
    eq(identityCredentials.status, 'active'),
    eq(identityCredentials.plannedAction, 'revoke'),
    sql`(${issuerPresentSql})`,
  ]
}

// #2 発行元で失効: 掃除（active な設置先の除去）→ アーカイブを促す
function issuerDeadBaseConditions(organizationId: string): SQL[] {
  return [
    eq(identityCredentials.organizationId, organizationId),
    eq(identityCredentials.status, 'active'),
    sql`(${issuerDeadSql})`,
  ]
}

// #3 発行元で未確認: 正常なスキャンで一覧から消えた（権限変更・削除の可能性を確認）
function issuerMissingBaseConditions(organizationId: string): SQL[] {
  return [
    eq(identityCredentials.organizationId, organizationId),
    eq(identityCredentials.status, 'active'),
    sql`${identityCredentials.issuerMissingSince} IS NOT NULL`,
  ]
}

// #4 設置先が全滅: リンクが 1 件以上あり、かつ active な Location へのリンクが 0 件。
// 「一度も設置先が登録されていない」ものは含めない（Location を作らない連携の誤検知防止）
function linksAllDeadBaseConditions(organizationId: string): SQL[] {
  return [
    eq(identityCredentials.organizationId, organizationId),
    eq(identityCredentials.status, 'active'),
    inArray(
      identityCredentials.id,
      db.select({ credentialId: nhiLinks.credentialId }).from(nhiLinks),
    ),
    notInArray(
      identityCredentials.id,
      db
        .select({ credentialId: nhiLinks.credentialId })
        .from(nhiLinks)
        .innerJoin(
          identityLocations,
          and(eq(nhiLinks.locationId, identityLocations.id), isNull(identityLocations.archivedAt)),
        ),
    ),
  ]
}

// #5 失効した鍵が残る場所: active な Location で、リンクする Credential が 1 件以上あり、
// すべて（archived または発行元に存在しない）。掃除を促す
function deadKeyDeployedConditions(organizationId: string, userId?: string): SQL[] {
  const conditions = [
    eq(identityLocations.organizationId, organizationId),
    isNull(identityLocations.archivedAt),
    inArray(
      identityLocations.id,
      db.select({ locationId: nhiLinks.locationId }).from(nhiLinks),
    ),
    // 「生きている Credential」へのリンクが 1 件もない
    notInArray(
      identityLocations.id,
      db
        .select({ locationId: nhiLinks.locationId })
        .from(nhiLinks)
        .innerJoin(
          identityCredentials,
          and(
            eq(nhiLinks.credentialId, identityCredentials.id),
            eq(identityCredentials.status, 'active'),
            sql`(${issuerPresentSql})`,
          ),
        ),
    ),
  ]

  if (userId) {
    const myLocationIds = db
      .select({ locationId: locationAdmins.locationId })
      .from(locationAdmins)
      .where(eq(locationAdmins.userId, userId))
    conditions.push(inArray(identityLocations.id, myLocationIds))
  }

  return conditions
}

const credentialTaskSelectFields = {
  credentialId: identityCredentials.id,
  serviceName: services.name,
  keyTypeName: credentialKeyTypes.name,
  identifierHint: identityCredentials.identifierHint,
  createdAt: identityCredentials.createdAt,
}

type CredentialTaskRow = {
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  createdAt: Date
}

function queryCredentialTaskList(
  baseConditions: SQL[],
  userId?: string,
): Promise<CredentialTaskRow[]> {
  return queryCredentialTaskRows(
    (conditions) => db
      .select(credentialTaskSelectFields)
      .from(identityCredentials)
      .innerJoin(services, eq(identityCredentials.serviceId, services.id))
      .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))
      .where(and(...conditions)),
    baseConditions,
    userId,
  )
}

export function toRevokePendingTask(row: CredentialTaskRow): RevokePendingTask {
  return {
    taskType: 'revoke_pending' as const,
    credentialId: row.credentialId,
    serviceName: row.serviceName,
    keyTypeName: row.keyTypeName,
    identifierHint: row.identifierHint,
    createdAt: row.createdAt,
  }
}

export function toLinksAllDeadTask(row: CredentialTaskRow): LinksAllDeadTask {
  return {
    taskType: 'links_all_dead' as const,
    credentialId: row.credentialId,
    serviceName: row.serviceName,
    keyTypeName: row.keyTypeName,
    identifierHint: row.identifierHint,
    createdAt: row.createdAt,
  }
}

export async function getRevokePendingTasks(organizationId: string, userId?: string): Promise<RevokePendingTask[]> {
  const rows = await queryCredentialTaskList(revokePendingBaseConditions(organizationId), userId)
  return rows.map(toRevokePendingTask)
}

export function countRevokePendingTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(revokePendingBaseConditions(organizationId), userId)
}

export async function getIssuerDeadTasks(organizationId: string, userId?: string): Promise<IssuerDeadTask[]> {
  const rows = await queryCredentialTaskRows(
    (conditions) => db
      .select({
        credentialId: identityCredentials.id,
        serviceName: services.name,
        keyTypeName: credentialKeyTypes.name,
        identifierHint: identityCredentials.identifierHint,
        issuerStatus: identityCredentials.issuerStatus,
        // 掃除が必要な設置先の数（active な Location へのリンク数）
        activeLocationCount: sql<number>`(
          SELECT count(*)::int FROM ${nhiLinks}
          INNER JOIN ${identityLocations}
            ON ${nhiLinks.locationId} = ${identityLocations.id}
            AND ${identityLocations.archivedAt} IS NULL
          WHERE ${nhiLinks.credentialId} = ${identityCredentials.id}
        )`,
      })
      .from(identityCredentials)
      .innerJoin(services, eq(identityCredentials.serviceId, services.id))
      .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))
      .where(and(...conditions)),
    issuerDeadBaseConditions(organizationId),
    userId,
  )
  return rows.map((row) => ({
    taskType: 'issuer_dead' as const,
    credentialId: row.credentialId,
    serviceName: row.serviceName,
    keyTypeName: row.keyTypeName,
    identifierHint: row.identifierHint,
    issuerStatus: row.issuerStatus,
    activeLocationCount: row.activeLocationCount,
  }))
}

export function countIssuerDeadTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(issuerDeadBaseConditions(organizationId), userId)
}

export async function getIssuerMissingTasks(organizationId: string, userId?: string): Promise<IssuerMissingTask[]> {
  const rows = await queryCredentialTaskRows(
    (conditions) => db
      .select({
        credentialId: identityCredentials.id,
        serviceName: services.name,
        keyTypeName: credentialKeyTypes.name,
        identifierHint: identityCredentials.identifierHint,
        issuerMissingSince: identityCredentials.issuerMissingSince,
      })
      .from(identityCredentials)
      .innerJoin(services, eq(identityCredentials.serviceId, services.id))
      .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))
      .where(and(...conditions)),
    issuerMissingBaseConditions(organizationId),
    userId,
  )
  return rows.map((row) => ({
    taskType: 'issuer_missing' as const,
    credentialId: row.credentialId,
    serviceName: row.serviceName,
    keyTypeName: row.keyTypeName,
    identifierHint: row.identifierHint,
    issuerMissingSince: row.issuerMissingSince,
  }))
}

export function countIssuerMissingTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(issuerMissingBaseConditions(organizationId), userId)
}

export async function getLinksAllDeadTasks(organizationId: string, userId?: string): Promise<LinksAllDeadTask[]> {
  const rows = await queryCredentialTaskList(linksAllDeadBaseConditions(organizationId), userId)
  return rows.map(toLinksAllDeadTask)
}

export function countLinksAllDeadTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(linksAllDeadBaseConditions(organizationId), userId)
}

export async function getDeadKeyDeployedTasks(organizationId: string, userId?: string): Promise<DeadKeyDeployedTask[]> {
  const rows = await db
    .select({
      locationId: identityLocations.id,
      identifier: identityLocations.identifier,
      serviceName: services.name,
      typeName: locationTypes.name,
      path: identityLocations.path,
    })
    .from(identityLocations)
    .innerJoin(services, eq(identityLocations.serviceId, services.id))
    .innerJoin(locationTypes, eq(identityLocations.typeId, locationTypes.id))
    .where(and(...deadKeyDeployedConditions(organizationId, userId)))

  return rows.map((row) => ({
    taskType: 'dead_key_deployed' as const,
    locationId: row.locationId,
    identifier: row.identifier,
    serviceName: row.serviceName,
    typeName: row.typeName,
    path: row.path,
  }))
}

export async function countDeadKeyDeployedTasks(organizationId: string, userId?: string): Promise<number> {
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(identityLocations)
    .where(and(...deadKeyDeployedConditions(organizationId, userId)))
  return rows[0]?.count ?? 0
}

// #6 切断済み連携由来: 由来のインテグレーションが disconnected のまま残っている
// Location / Credential。再接続かアーカイブ（掃除）の判断を促す
export type IntegrationDisconnectedTask = {
  taskType: 'integration_disconnected'
  /** 'location' | 'credential' */
  entity: 'location' | 'credential'
  entityId: string
  displayName: string
  serviceName: string
  integrationName: string
}

export async function getIntegrationDisconnectedTasks(
  organizationId: string,
  userId?: string,
): Promise<IntegrationDisconnectedTask[]> {
  const disconnectedIntegrations = disconnectedIntegrationIds(organizationId)

  const locationConditions: SQL[] = [
    eq(identityLocations.organizationId, organizationId),
    isNull(identityLocations.archivedAt),
    inArray(identityLocations.integrationId, disconnectedIntegrations),
  ]
  if (userId) {
    locationConditions.push(inArray(
      identityLocations.id,
      db.select({ locationId: locationAdmins.locationId })
        .from(locationAdmins)
        .where(eq(locationAdmins.userId, userId)),
    ))
  }

  // Location 側と Credential 側は独立しているため並行に取得する
  const [locationRows, credentialRows] = await Promise.all([
    db
      .select({
        entityId: identityLocations.id,
        displayName: identityLocations.identifier,
        serviceName: services.name,
        integrationName: integrations.displayName,
      })
      .from(identityLocations)
      .innerJoin(services, eq(identityLocations.serviceId, services.id))
      .innerJoin(integrations, eq(identityLocations.integrationId, integrations.id))
      .where(and(...locationConditions)),
    queryCredentialTaskRows(
      (conditions) => db
        .select({
          credentialId: identityCredentials.id,
          displayName: sql<string>`${services.name} || ' / ' || ${credentialKeyTypes.name}`,
          serviceName: services.name,
          integrationName: integrations.displayName,
        })
        .from(identityCredentials)
        .innerJoin(services, eq(identityCredentials.serviceId, services.id))
        .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))
        .innerJoin(integrations, eq(identityCredentials.sourceIntegrationId, integrations.id))
        .where(and(...conditions)),
      integrationDisconnectedCredentialBaseConditions(organizationId, disconnectedIntegrations),
      userId,
    ),
  ])

  return [
    ...locationRows.map((row) => ({
      taskType: 'integration_disconnected' as const,
      entity: 'location' as const,
      entityId: row.entityId,
      displayName: row.displayName,
      serviceName: row.serviceName,
      integrationName: row.integrationName,
    })),
    ...credentialRows.map((row) => ({
      taskType: 'integration_disconnected' as const,
      entity: 'credential' as const,
      entityId: row.credentialId,
      displayName: row.displayName,
      serviceName: row.serviceName,
      integrationName: row.integrationName,
    })),
  ]
}

function integrationDisconnectedCredentialBaseConditions(
  organizationId: string,
  disconnectedIntegrations: ReturnType<typeof disconnectedIntegrationIds>,
): SQL[] {
  return [
    eq(identityCredentials.organizationId, organizationId),
    eq(identityCredentials.status, 'active'),
    inArray(identityCredentials.sourceIntegrationId, disconnectedIntegrations),
  ]
}

function disconnectedIntegrationIds(organizationId: string) {
  return db
    .select({ id: integrations.id })
    .from(integrations)
    .where(and(
      eq(integrations.organizationId, organizationId),
      eq(integrations.status, 'disconnected'),
    ))
}

// 件数は行を取らずに count(*) で数える（タブのバッジ表示のために毎回全行を転送しない）
export async function countIntegrationDisconnectedTasks(
  organizationId: string,
  userId?: string,
): Promise<number> {
  const disconnected = disconnectedIntegrationIds(organizationId)

  const locationConditions: SQL[] = [
    eq(identityLocations.organizationId, organizationId),
    isNull(identityLocations.archivedAt),
    inArray(identityLocations.integrationId, disconnected),
  ]
  if (userId) {
    locationConditions.push(inArray(
      identityLocations.id,
      db.select({ locationId: locationAdmins.locationId })
        .from(locationAdmins)
        .where(eq(locationAdmins.userId, userId)),
    ))
  }

  const [locationRows, credentialCount] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(identityLocations)
      .where(and(...locationConditions)),
    countCredentialTasks(integrationDisconnectedCredentialBaseConditions(organizationId, disconnected), userId),
  ])
  return (locationRows[0]?.count ?? 0) + credentialCount
}

// #7 アーカイブ後も発行元に存在: 由来のインテグレーションが接続中で、直近のスキャンで
// 発行元に存在すると確認されているのに台帳では archived。§7 のガードにより通常は起きないが、
// 切断中のアーカイブ→再接続や、ガード導入前のデータで発生する。失効・削除か復元を促す
export type ArchivedButPresentTask = {
  taskType: 'archived_but_present'
  credentialId: string
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  issuerSyncedAt: Date | null
}

function archivedButPresentBaseConditions(organizationId: string): SQL[] {
  return [
    eq(identityCredentials.organizationId, organizationId),
    eq(identityCredentials.status, 'archived'),
    inArray(
      identityCredentials.sourceIntegrationId,
      db
        .select({ id: integrations.id })
        .from(integrations)
        .where(and(
          eq(integrations.organizationId, organizationId),
          ne(integrations.status, 'disconnected'),
        )),
    ),
    // 一度も同期していない行（issuer_synced_at が NULL）は「存在する」と言えないため除外
    sql`${identityCredentials.issuerSyncedAt} IS NOT NULL`,
    sql`(${issuerPresentSql})`,
  ]
}

export async function getArchivedButPresentTasks(
  organizationId: string,
  userId?: string,
): Promise<ArchivedButPresentTask[]> {
  const rows = await queryCredentialTaskRows(
    (conditions) => db
      .select({
        credentialId: identityCredentials.id,
        serviceName: services.name,
        keyTypeName: credentialKeyTypes.name,
        identifierHint: identityCredentials.identifierHint,
        issuerSyncedAt: identityCredentials.issuerSyncedAt,
      })
      .from(identityCredentials)
      .innerJoin(services, eq(identityCredentials.serviceId, services.id))
      .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))
      .where(and(...conditions)),
    archivedButPresentBaseConditions(organizationId),
    userId,
  )
  return rows.map((row) => ({
    taskType: 'archived_but_present' as const,
    credentialId: row.credentialId,
    serviceName: row.serviceName,
    keyTypeName: row.keyTypeName,
    identifierHint: row.identifierHint,
    issuerSyncedAt: row.issuerSyncedAt,
  }))
}

export function countArchivedButPresentTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(archivedButPresentBaseConditions(organizationId), userId)
}
