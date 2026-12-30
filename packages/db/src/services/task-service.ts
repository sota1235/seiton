import { and, desc, eq, isNull, ne, sql, inArray, notInArray } from 'drizzle-orm'
import type { SQL } from 'drizzle-orm'
import { union, type SelectedFields } from 'drizzle-orm/pg-core'
import type { SelectResultFields } from 'drizzle-orm/query-builders/select.types'
import { LOCATION_ARCHIVED_REASONS, rangeAfter, type ListRange } from '@seiton/shared'
import { db } from '../index'
import { credentialAdmins } from '../schema/credential-admins'
import { credentialKeyTypes } from '../schema/credential-key-types'
import { identityCredentials } from '../schema/identity-credentials'
import { identityLocations } from '../schema/identity-locations'
import { integrations } from '../schema/integrations'
import { locationAdmins } from '../schema/location-admins'
import { locationTypes } from '../schema/location-types'
import { nhiLinks } from '../schema/nhi-links'
import { noteCredentials } from '../schema/note-credentials'
import { notes } from '../schema/notes'
import { services } from '../schema/services'
import { teamMembers } from '../schema/team-members'
import {
  expiredConditions,
  expiringSoonConditions,
  issuerPresentSql,
  rotationDueConditions,
  upcomingIssuerExpiresAtSql,
  upcomingRotationDueAtSql,
} from './credential-deadline-service'
import type { LeakedTask } from './leak-task-service'

/**
 * 要対応タスクの導出（ADR 014）。タスクは保存せず、呼ばれるたびにインベントリから求める。
 * Task 画面（web）とチケットの同期（scanner。spec-issue-tracker.md）で同じ判定を使うため、ここに置く
 */

export type UnlinkedTask = {
  taskType: 'unlinked'
  locationId: string
  /** 任意の表示名。未設定なら null */
  locationName: string | null
  identifier: string
  serviceName: string
  typeName: string
  path: string
  firstDetectedAt: Date
}

export type RotationDueTask = {
  taskType: 'rotation_due'
  credentialId: string
  /** 任意の表示名。未設定なら null */
  credentialName: string | null
  serviceName: string
  keyTypeName: string
  lastRotatedAt: Date | null
  rotationPeriodDays: number
  createdAt: Date
}

export type ExpiringSoonTask = {
  taskType: 'expiring_soon'
  credentialId: string
  /** 任意の表示名。未設定なら null */
  credentialName: string | null
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  /** 近づいているローテーションの期日。該当しなければ null */
  rotationDueAt: Date | null
  /** 近づいている発行元の有効期限。該当しなければ null */
  issuerExpiresAt: Date | null
}

export type ExpiredTask = {
  taskType: 'expired'
  credentialId: string
  /** 任意の表示名。未設定なら null */
  credentialName: string | null
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  issuerExpiresAt: Date | null
}

export type NoteUnattachedTask = {
  taskType: 'note_unattached'
  credentialId: string
  /** 任意の表示名。未設定なら null */
  credentialName: string | null
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  createdAt: Date
}

export type TaskItem =
  | UnlinkedTask
  | RotationDueTask
  | ExpiringSoonTask
  | ExpiredTask
  | NoteUnattachedTask
  | RevokePendingTask
  | IssuerDeadTask
  | IssuerMissingTask
  | LinksAllDeadTask
  | DeadKeyDeployedTask
  | IntegrationDisconnectedTask
  | ArchivedButPresentTask
  | LeakedTask

/** 全種別で共通の取得関数の形。登録の新しい順（期限が近いものだけは期限の早い順）に返す。range を省略すると全件 */
type GetTasks<T extends TaskItem> = (organizationId: string, userId?: string, range?: ListRange) => Promise<T[]>

/**
 * 行に taskType を付与するだけの変換を作る。
 * select の列名・型を Task 型と一致させておく前提（列の写経を各タスクで繰り返さないため）
 */
function withTaskType<T extends TaskItem['taskType']>(taskType: T) {
  return <Row extends object>(row: Row) => ({ taskType, ...row })
}

// 同時刻に登録されたものがページをまたいで重複・欠落しないよう、最後に id で順序を決める
const newestLocationFirst = [desc(identityLocations.firstDetectedAt), desc(identityLocations.id)]
const newestCredentialFirst = [desc(identityCredentials.createdAt), desc(identityCredentials.id)]

/** 並び順を決めたクエリのうち、range の行だけを取得する */
function inRange<Row>(
  query: PromiseLike<Row[]> & { limit(limit: number): { offset(offset: number): PromiseLike<Row[]> } },
  range?: ListRange,
): PromiseLike<Row[]> {
  return range ? query.limit(range.limit).offset(range.offset) : query
}

/** myTask フィルタ: 自分が管理者か、自分のチームがオーナーチームの Location の id */
function myLocationIdsSubquery(userId: string) {
  return union(
    db
      .select({ locationId: locationAdmins.locationId })
      .from(locationAdmins)
      .where(eq(locationAdmins.userId, userId)),
    db
      .select({ locationId: identityLocations.id })
      .from(identityLocations)
      .innerJoin(teamMembers, eq(identityLocations.ownerTeamId, teamMembers.teamId))
      .where(eq(teamMembers.userId, userId)),
  )
}

function unlinkedConditions(organizationId: string, userId?: string): SQL[] {
  const conditions = [
    eq(identityLocations.organizationId, organizationId),
    isNull(identityLocations.archivedAt),
    isNull(nhiLinks.id),
  ]

  if (userId) {
    conditions.push(inArray(identityLocations.id, myLocationIdsSubquery(userId)))
  }

  return conditions
}

export const getUnlinkedTasks: GetTasks<UnlinkedTask> = async (organizationId, userId, range) => {
  const query = db
    .select({
      locationId: identityLocations.id,
      locationName: identityLocations.name,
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
    .orderBy(...newestLocationFirst)

  return (await inRange(query, range)).map(withTaskType('unlinked'))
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

/** myTask フィルタ: 自分が管理者か、自分のチームがオーナーチームの Credential の id */
export function myCredentialIdsSubquery(userId: string) {
  return union(
    db
      .select({ credentialId: credentialAdmins.credentialId })
      .from(credentialAdmins)
      .where(eq(credentialAdmins.userId, userId)),
    db
      .select({ credentialId: identityCredentials.id })
      .from(identityCredentials)
      .innerJoin(teamMembers, eq(identityCredentials.ownerTeamId, teamMembers.teamId))
      .where(eq(teamMembers.userId, userId)),
  )
}

function credentialTaskConditions(baseConditions: SQL[], userId?: string): SQL | undefined {
  return and(
    ...baseConditions,
    userId ? inArray(identityCredentials.id, myCredentialIdsSubquery(userId)) : undefined,
  )
}

/** Credential 系タスクの select 定義 */
type CredentialTaskSelection = SelectedFields & { credentialId: typeof identityCredentials.id }

/**
 * Credential 系タスクの行取得。表示列用に services / credentialKeyTypes を JOIN する
 * （FK は NOT NULL なので INNER JOIN で行は減らない）。
 *
 * drizzle のクエリビルダは選択列をジェネリックにしたままメソッドチェーンできない
 * （from() の戻り型が未解決の条件型になり innerJoin が見えなくなる）ため、
 * 具象型（CredentialTaskSelection）で実行し、行の型だけを選択列から導出してキャストする。
 * JOIN がすべて INNER である前提で SelectResultFields<TSelection> が正確な行型になる
 */
async function queryCredentialTaskList<TSelection extends CredentialTaskSelection>(
  selectFields: TSelection,
  baseConditions: SQL[],
  { userId, range, orderBy = newestCredentialFirst }: { userId: string | undefined; range: ListRange | undefined; orderBy?: SQL[] },
): Promise<SelectResultFields<TSelection>[]> {
  const query = db
    .select(selectFields as CredentialTaskSelection)
    .from(identityCredentials)
    .innerJoin(services, eq(identityCredentials.serviceId, services.id))
    .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))
    .where(credentialTaskConditions(baseConditions, userId))
    .orderBy(...orderBy)
  return (await inRange(query, range)) as SelectResultFields<TSelection>[]
}

// Credential 系タスクの件数取得。base 条件は identityCredentials の列しか参照しないため
// 表示列用の services / credentialKeyTypes JOIN（FK は NOT NULL）を省く
async function countCredentialTasks(baseConditions: SQL[], userId?: string): Promise<number> {
  const rows = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(identityCredentials)
    .where(credentialTaskConditions(baseConditions, userId))
  return rows[0]?.count ?? 0
}

/** Credential 系タスクの base 条件の共通部分: 組織内の active な Credential */
function activeCredentialConditions(organizationId: string): SQL[] {
  return [
    eq(identityCredentials.organizationId, organizationId),
    eq(identityCredentials.status, 'active'),
  ]
}

/** Credential 系タスク全種別で共通の表示列 */
const credentialTaskBaseSelectFields = {
  credentialId: identityCredentials.id,
  credentialName: identityCredentials.name,
  serviceName: services.name,
  keyTypeName: credentialKeyTypes.name,
}

/** note_unattached / revoke_pending / links_all_dead で使う表示列 */
const credentialTaskSelectFields = {
  ...credentialTaskBaseSelectFields,
  identifierHint: identityCredentials.identifierHint,
  createdAt: identityCredentials.createdAt,
}

type CredentialTaskRow = {
  credentialId: string
  /** 任意の表示名。未設定なら null */
  credentialName: string | null
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  createdAt: Date
}

export function countRotationDueTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(rotationDueConditions(organizationId), userId)
}

export function countNoteUnattachedTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(noteUnattachedBaseConditions(organizationId), userId)
}

const rotationDueSelectFields = {
  ...credentialTaskBaseSelectFields,
  lastRotatedAt: identityCredentials.lastRotatedAt,
  rotationPeriodDays: identityCredentials.rotationPeriodDays,
  createdAt: identityCredentials.createdAt,
}

// rotationPeriodDays は base 条件（IS NOT NULL）で絞っているため非 null として扱う
export function toRotationDueTask(row: {
  credentialId: string
  /** 任意の表示名。未設定なら null */
  credentialName: string | null
  serviceName: string
  keyTypeName: string
  lastRotatedAt: Date | null
  rotationPeriodDays: number | null
  createdAt: Date
}): RotationDueTask {
  return {
    taskType: 'rotation_due' as const,
    ...row,
    rotationPeriodDays: row.rotationPeriodDays!,
  }
}

export const getRotationDueTasks: GetTasks<RotationDueTask> = async (organizationId, userId, range) => {
  const rows = await queryCredentialTaskList(rotationDueSelectFields, rotationDueConditions(organizationId), { userId, range })
  return rows.map(toRotationDueTask)
}

function noteUnattachedBaseConditions(organizationId: string): SQL[] {
  return [
    ...activeCredentialConditions(organizationId),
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

export const toNoteUnattachedTask: (row: CredentialTaskRow) => NoteUnattachedTask = withTaskType('note_unattached')

export const getNoteUnattachedTasks: GetTasks<NoteUnattachedTask> = async (organizationId, userId, range) => {
  const rows = await queryCredentialTaskList(credentialTaskSelectFields, noteUnattachedBaseConditions(organizationId), { userId, range })
  return rows.map(toNoteUnattachedTask)
}

// ──────────────────────────────────────────────────────────────
// spec-inventory-lifecycle.md §5 の要対応タスク（すべて導出。状態は保存しない）
// ──────────────────────────────────────────────────────────────

export type RevokePendingTask = {
  taskType: 'revoke_pending'
  credentialId: string
  /** 任意の表示名。未設定なら null */
  credentialName: string | null
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  createdAt: Date
}

export type IssuerDeadTask = {
  taskType: 'issuer_dead'
  credentialId: string
  /** 任意の表示名。未設定なら null */
  credentialName: string | null
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  issuerStatus: string | null
  activeLocationCount: number
}

export type IssuerMissingTask = {
  taskType: 'issuer_missing'
  credentialId: string
  /** 任意の表示名。未設定なら null */
  credentialName: string | null
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  issuerMissingSince: Date | null
}

export type LinksAllDeadTask = {
  taskType: 'links_all_dead'
  credentialId: string
  /** 任意の表示名。未設定なら null */
  credentialName: string | null
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  createdAt: Date
  /** 設置先のうち、API が無効化されてアーカイブされた Location の数。1 件以上なら中身が残っている可能性がある */
  apiDisabledLocationCount: number
}

export type DeadKeyDeployedTask = {
  taskType: 'dead_key_deployed'
  locationId: string
  /** 任意の表示名。未設定なら null */
  locationName: string | null
  identifier: string
  serviceName: string
  typeName: string
  path: string
}

/** 発行元の状態が失効系か（NULL は含まない） */
const issuerDeadSql = sql`${identityCredentials.issuerStatus} IS NOT NULL AND ${identityCredentials.issuerStatus} <> 'active'`

/** 期限が近いものは、2 つの期限のうち早いほうの順に並べる（LEAST は NULL を無視する） */
const earliestDeadlineFirst = [
  sql`LEAST(${upcomingRotationDueAtSql}, ${upcomingIssuerExpiresAtSql})`,
  sql`${identityCredentials.id}`,
]

export const getExpiringSoonTasks: GetTasks<ExpiringSoonTask> = async (organizationId, userId, range) => {
  const rows = await queryCredentialTaskList(
    {
      ...credentialTaskBaseSelectFields,
      identifierHint: identityCredentials.identifierHint,
      rotationDueAt: sql<Date | null>`${upcomingRotationDueAtSql}`.mapWith(identityCredentials.issuerExpiresAt),
      issuerExpiresAt: sql<Date | null>`${upcomingIssuerExpiresAtSql}`.mapWith(identityCredentials.issuerExpiresAt),
    },
    expiringSoonConditions(organizationId),
    { userId, range, orderBy: earliestDeadlineFirst },
  )
  return rows.map(withTaskType('expiring_soon'))
}

export function countExpiringSoonTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(expiringSoonConditions(organizationId), userId)
}

export const getExpiredTasks: GetTasks<ExpiredTask> = async (organizationId, userId, range) => {
  const rows = await queryCredentialTaskList(
    {
      ...credentialTaskBaseSelectFields,
      identifierHint: identityCredentials.identifierHint,
      issuerExpiresAt: identityCredentials.issuerExpiresAt,
    },
    expiredConditions(organizationId),
    { userId, range },
  )
  return rows.map(withTaskType('expired'))
}

export function countExpiredTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(expiredConditions(organizationId), userId)
}

// #1 廃止予定: 宣言済みだが発行元にまだ存在する（失効作業の督促）。
// 発行元で失効または消失が確認されると条件が自動的に偽になり、issuer_dead / issuer_missing に引き継がれる
function revokePendingBaseConditions(organizationId: string): SQL[] {
  return [
    ...activeCredentialConditions(organizationId),
    eq(identityCredentials.plannedAction, 'revoke'),
    sql`(${issuerPresentSql})`,
  ]
}

// #2 発行元で失効: 掃除（active な設置先の除去）→ アーカイブを促す
function issuerDeadBaseConditions(organizationId: string): SQL[] {
  return [
    ...activeCredentialConditions(organizationId),
    sql`(${issuerDeadSql})`,
  ]
}

// #3 発行元で未確認: 正常なスキャンで一覧から消えた（権限変更・削除の可能性を確認）
function issuerMissingBaseConditions(organizationId: string): SQL[] {
  return [
    ...activeCredentialConditions(organizationId),
    sql`${identityCredentials.issuerMissingSince} IS NOT NULL`,
  ]
}

// #4 設置先が全滅: リンクが 1 件以上あり、かつ active な Location へのリンクが 0 件。
// 「一度も設置先が登録されていない」ものは含めない（Location を作らない連携の誤検知防止）
function linksAllDeadBaseConditions(organizationId: string): SQL[] {
  return [
    ...activeCredentialConditions(organizationId),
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
    conditions.push(inArray(identityLocations.id, myLocationIdsSubquery(userId)))
  }

  return conditions
}

export const toRevokePendingTask: (row: CredentialTaskRow) => RevokePendingTask = withTaskType('revoke_pending')

export const getRevokePendingTasks: GetTasks<RevokePendingTask> = async (organizationId, userId, range) => {
  const rows = await queryCredentialTaskList(credentialTaskSelectFields, revokePendingBaseConditions(organizationId), { userId, range })
  return rows.map(toRevokePendingTask)
}

export function countRevokePendingTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(revokePendingBaseConditions(organizationId), userId)
}

export const getIssuerDeadTasks: GetTasks<IssuerDeadTask> = async (organizationId, userId, range) => {
  const rows = await queryCredentialTaskList(
    {
      ...credentialTaskBaseSelectFields,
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
    },
    issuerDeadBaseConditions(organizationId),
    { userId, range },
  )
  return rows.map(withTaskType('issuer_dead'))
}

export function countIssuerDeadTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(issuerDeadBaseConditions(organizationId), userId)
}

export const getIssuerMissingTasks: GetTasks<IssuerMissingTask> = async (organizationId, userId, range) => {
  const rows = await queryCredentialTaskList(
    {
      ...credentialTaskBaseSelectFields,
      identifierHint: identityCredentials.identifierHint,
      issuerMissingSince: identityCredentials.issuerMissingSince,
    },
    issuerMissingBaseConditions(organizationId),
    { userId, range },
  )
  return rows.map(withTaskType('issuer_missing'))
}

export function countIssuerMissingTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(issuerMissingBaseConditions(organizationId), userId)
}

export const getLinksAllDeadTasks: GetTasks<LinksAllDeadTask> = async (organizationId, userId, range) => {
  const rows = await queryCredentialTaskList(
    {
      ...credentialTaskSelectFields,
      apiDisabledLocationCount: sql<number>`(
        SELECT count(*)::int FROM ${nhiLinks}
        INNER JOIN ${identityLocations}
          ON ${nhiLinks.locationId} = ${identityLocations.id}
          AND ${identityLocations.archivedReason} = ${LOCATION_ARCHIVED_REASONS.API_DISABLED}
        WHERE ${nhiLinks.credentialId} = ${identityCredentials.id}
      )`,
    },
    linksAllDeadBaseConditions(organizationId),
    { userId, range },
  )
  return rows.map(withTaskType('links_all_dead'))
}

export function countLinksAllDeadTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(linksAllDeadBaseConditions(organizationId), userId)
}

export const getDeadKeyDeployedTasks: GetTasks<DeadKeyDeployedTask> = async (organizationId, userId, range) => {
  const query = db
    .select({
      locationId: identityLocations.id,
      locationName: identityLocations.name,
      identifier: identityLocations.identifier,
      serviceName: services.name,
      typeName: locationTypes.name,
      path: identityLocations.path,
    })
    .from(identityLocations)
    .innerJoin(services, eq(identityLocations.serviceId, services.id))
    .innerJoin(locationTypes, eq(identityLocations.typeId, locationTypes.id))
    .where(and(...deadKeyDeployedConditions(organizationId, userId)))
    .orderBy(...newestLocationFirst)

  return (await inRange(query, range)).map(withTaskType('dead_key_deployed'))
}

export function countDeadKeyDeployedTasks(organizationId: string, userId?: string): Promise<number> {
  return countLocations(and(...deadKeyDeployedConditions(organizationId, userId)))
}

async function countLocations(conditions: SQL | undefined): Promise<number> {
  const rows = await db.select({ count: sql<number>`count(*)::int` }).from(identityLocations).where(conditions)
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
  /** displayName を補う、サービスと種別。displayName がすでに同じ内容のときは null */
  detail: string | null
  /** 名前を付けた Location の識別子。displayName が識別子のときと、Credential では null */
  identifier: string | null
  serviceName: string
  integrationName: string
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

type DisconnectedIntegrationIds = ReturnType<typeof disconnectedIntegrationIds>

// Location 側の所有権ルールは myLocationIdsSubquery が持つため、
// 条件に直接 myTask フィルタを足す
function integrationDisconnectedLocationConditions(
  organizationId: string,
  disconnectedIntegrations: DisconnectedIntegrationIds,
  userId?: string,
): SQL[] {
  const conditions: SQL[] = [
    eq(identityLocations.organizationId, organizationId),
    isNull(identityLocations.archivedAt),
    inArray(identityLocations.integrationId, disconnectedIntegrations),
  ]
  if (userId) {
    conditions.push(inArray(identityLocations.id, myLocationIdsSubquery(userId)))
  }
  return conditions
}

function integrationDisconnectedCredentialBaseConditions(
  organizationId: string,
  disconnectedIntegrations: DisconnectedIntegrationIds,
): SQL[] {
  return [
    ...activeCredentialConditions(organizationId),
    inArray(identityCredentials.sourceIntegrationId, disconnectedIntegrations),
  ]
}

export const getIntegrationDisconnectedTasks: GetTasks<IntegrationDisconnectedTask> = async (organizationId, userId, range) => {
  const disconnectedIntegrations = disconnectedIntegrationIds(organizationId)

  const locationConditions = and(
    ...integrationDisconnectedLocationConditions(organizationId, disconnectedIntegrations, userId),
  )

  // Location の後に Credential を並べる。Credential 側は、Location の件数を差し引いた範囲を取る
  const loadLocations = () => inRange(
    db
      .select({
        entityId: identityLocations.id,
        locationName: identityLocations.name,
        identifier: identityLocations.identifier,
        serviceName: services.name,
        integrationName: integrations.displayName,
      })
      .from(identityLocations)
      .innerJoin(services, eq(identityLocations.serviceId, services.id))
      .innerJoin(integrations, eq(identityLocations.integrationId, integrations.id))
      .where(locationConditions)
      .orderBy(...newestLocationFirst),
    range,
  )
  // integrations の JOIN が追加で必要なため queryCredentialTaskList は使わず直接組む
  const loadCredentials = (credentialRange?: ListRange) => inRange(
    db
      .select({
        credentialId: identityCredentials.id,
        credentialName: identityCredentials.name,
        keyTypeName: credentialKeyTypes.name,
        serviceName: services.name,
        integrationName: integrations.displayName,
      })
      .from(identityCredentials)
      .innerJoin(services, eq(identityCredentials.serviceId, services.id))
      .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))
      .innerJoin(integrations, eq(identityCredentials.sourceIntegrationId, integrations.id))
      .where(credentialTaskConditions(
        integrationDisconnectedCredentialBaseConditions(organizationId, disconnectedIntegrations),
        userId,
      ))
      .orderBy(...newestCredentialFirst),
    credentialRange,
  )

  const [locationRows, credentialRows] = await Promise.all([
    loadLocations(),
    range
      ? countLocations(locationConditions).then((count) => loadCredentials(rangeAfter(range, count)))
      : loadCredentials(),
  ])

  return [
    ...locationRows.map(({ locationName, identifier, ...row }) => ({
      taskType: 'integration_disconnected' as const,
      entity: 'location' as const,
      ...row,
      displayName: locationName ?? identifier,
      identifier: locationName === null ? null : identifier,
      detail: row.serviceName,
    })),
    ...credentialRows.map(({ credentialId, credentialName, keyTypeName, ...row }) => {
      const typeLabel = `${row.serviceName} / ${keyTypeName}`
      return {
        taskType: 'integration_disconnected' as const,
        entity: 'credential' as const,
        entityId: credentialId,
        displayName: credentialName ?? typeLabel,
        detail: credentialName ? typeLabel : null,
        identifier: null,
        ...row,
      }
    }),
  ]
}

// 件数は行を取らずに count(*) で数える（タブのバッジ表示のために毎回全行を転送しない）
export async function countIntegrationDisconnectedTasks(
  organizationId: string,
  userId?: string,
): Promise<number> {
  const disconnected = disconnectedIntegrationIds(organizationId)

  const [locationCount, credentialCount] = await Promise.all([
    countLocations(and(...integrationDisconnectedLocationConditions(organizationId, disconnected, userId))),
    countCredentialTasks(integrationDisconnectedCredentialBaseConditions(organizationId, disconnected), userId),
  ])
  return locationCount + credentialCount
}

// #7 アーカイブ後も発行元に存在: 由来のインテグレーションが接続中で、直近のスキャンで
// 発行元に存在すると確認されているのに台帳では archived。§7 のガードにより通常は起きないが、
// 切断中のアーカイブ→再接続や、ガード導入前のデータで発生する。失効・削除か復元を促す
export type ArchivedButPresentTask = {
  taskType: 'archived_but_present'
  credentialId: string
  /** 任意の表示名。未設定なら null */
  credentialName: string | null
  serviceName: string
  keyTypeName: string
  identifierHint: string | null
  issuerSyncedAt: Date | null
}

// 他の Credential 系タスクと違い archived な Credential が対象なので activeCredentialConditions は使わない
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

export const getArchivedButPresentTasks: GetTasks<ArchivedButPresentTask> = async (organizationId, userId, range) => {
  const rows = await queryCredentialTaskList(
    {
      ...credentialTaskBaseSelectFields,
      identifierHint: identityCredentials.identifierHint,
      issuerSyncedAt: identityCredentials.issuerSyncedAt,
    },
    archivedButPresentBaseConditions(organizationId),
    { userId, range },
  )
  return rows.map(withTaskType('archived_but_present'))
}

export function countArchivedButPresentTasks(organizationId: string, userId?: string): Promise<number> {
  return countCredentialTasks(archivedButPresentBaseConditions(organizationId), userId)
}
