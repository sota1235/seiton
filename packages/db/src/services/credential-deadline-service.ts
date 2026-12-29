import { and, eq, gte, inArray, isNotNull, isNull, lt, lte, notInArray, sql, type AnyColumn, type SQL } from 'drizzle-orm'
import { union } from 'drizzle-orm/pg-core'
import { EXPIRING_SOON_DAYS } from '@seiton/shared'
import { db } from '../index'
import { identityCredentials } from '../schema/identity-credentials'
import { services } from '../schema/services'
import { credentialKeyTypes } from '../schema/credential-key-types'
import { credentialAdmins } from '../schema/credential-admins'
import { noteAdmins } from '../schema/note-admins'
import { noteCredentials } from '../schema/note-credentials'
import { notes } from '../schema/notes'

/**
 * 期限（ローテーションの期日・発行元の有効期限）による要対応の条件。
 * Task 画面（task-service.ts）と Slack 通知（scanner）で同じ条件を使うため、ここに置く
 */

/** 発行元の状態が「生きている」とみなせるか。NULL（未取得・手動管理）は生きている扱い */
export const issuerAliveSql = sql`COALESCE(${identityCredentials.issuerStatus}, 'active') = 'active'`
/**
 * 発行元に「存在する」とみなせるか = 失効していない かつ 一覧から消えていない。
 * 状態が取れないクラス（issuer_status が常に NULL）では issuer_missing_since だけが判定材料になる
 */
export const issuerPresentSql = sql`(${issuerAliveSql}) AND ${identityCredentials.issuerMissingSince} IS NULL`

/** ローテーションの期日。周期が未設定なら NULL */
export const rotationDueAtSql = sql`(COALESCE(${identityCredentials.lastRotatedAt}, ${identityCredentials.createdAt}) + (${identityCredentials.rotationPeriodDays} || ' days')::interval)`

// 近づいている期日だけを返す（まだ先・すでに過ぎたものは NULL）。
// 知らせ始める日数は @seiton/shared の rotationNoticeDays と同じ計算
export const upcomingRotationDueAtSql = sql`CASE
  WHEN ${rotationDueAtSql} > NOW()
    AND ${rotationDueAtSql} <= NOW() + make_interval(days => LEAST(${EXPIRING_SOON_DAYS}::int, GREATEST(1, ${identityCredentials.rotationPeriodDays} / 3)))
  THEN ${rotationDueAtSql} END`
export const upcomingIssuerExpiresAtSql = sql`CASE
  WHEN ${identityCredentials.issuerExpiresAt} > NOW()
    AND ${identityCredentials.issuerExpiresAt} <= NOW() + make_interval(days => ${EXPIRING_SOON_DAYS}::int)
  THEN ${identityCredentials.issuerExpiresAt} END`

/** 新しいキーに入れ替え済みのキー。失効させるだけなので、ローテーションは促さない */
function notReplacedCondition(organizationId: string): SQL {
  return notInArray(
    identityCredentials.id,
    db
      .select({ id: identityCredentials.replacesCredentialId })
      .from(identityCredentials)
      .where(
        and(
          eq(identityCredentials.organizationId, organizationId),
          isNotNull(identityCredentials.replacesCredentialId),
        ),
      ),
  )
}

function activeConditions(organizationId: string): SQL[] {
  return [
    eq(identityCredentials.organizationId, organizationId),
    eq(identityCredentials.status, 'active'),
  ]
}

/** ローテーション: 周期を過ぎた。新しいキーに入れ替え済みのものは含めない */
export function rotationDueConditions(organizationId: string): SQL[] {
  return [
    ...activeConditions(organizationId),
    sql`${identityCredentials.rotationPeriodDays} IS NOT NULL`,
    lte(rotationDueAtSql, sql`NOW()`),
    notReplacedCondition(organizationId),
  ]
}

/**
 * 期限が近い: ローテーションか有効期限のどちらかが近い。
 * 廃止予定のもの・新しいキーに入れ替え済みのもの・発行元で失効や消失したものは、更新する必要がないため含めない
 */
export function expiringSoonConditions(organizationId: string): SQL[] {
  return [
    ...activeConditions(organizationId),
    sql`COALESCE(${upcomingRotationDueAtSql}, ${upcomingIssuerExpiresAtSql}) IS NOT NULL`,
    isNull(identityCredentials.plannedAction),
    sql`(${issuerPresentSql})`,
    notReplacedCondition(organizationId),
  ]
}

/** 有効期限切れ: 失効・消失が確認済みなら issuer_dead / issuer_missing に任せる */
export function expiredConditions(organizationId: string): SQL[] {
  return [
    ...activeConditions(organizationId),
    lte(identityCredentials.issuerExpiresAt, sql`NOW()`),
    sql`(${issuerPresentSql})`,
  ]
}

/**
 * 対象を通知先で絞る。
 * - team: そのチームが管理するもの
 * - unrouted: routedTeamIds のチームが管理していないもの（組織のチャンネルに送る分）。
 *   送信中に設定が変わっても漏れや重複が出ないよう、通知するチームは呼び出し側が渡す
 * - user: その人が管理者のもの。Credential 自身の管理者と、active なノートの管理者の両方（note-service.ts と同じ）
 */
export type CredentialDeadlineScope =
  | { kind: 'team'; teamId: string }
  | { kind: 'unrouted'; routedTeamIds: string[] }
  | { kind: 'user'; userId: string }

/**
 * 条件に合うチームが管理する Credential の ID。管理チームの決まり方は note-service.ts の
 * resolveEffectiveMetadataBulk と同じで、Credential 自身のチームを優先し、未設定なら active なノートのチームを使う
 */
function credentialIdsOwnedBy(organizationId: string, matchesTeam: (teamId: AnyColumn) => SQL) {
  return union(
    db
      .select({ id: identityCredentials.id })
      .from(identityCredentials)
      .where(
        and(eq(identityCredentials.organizationId, organizationId), matchesTeam(identityCredentials.ownerTeamId)),
      ),
    db
      .select({ id: identityCredentials.id })
      .from(identityCredentials)
      .innerJoin(noteCredentials, eq(noteCredentials.credentialId, identityCredentials.id))
      .innerJoin(notes, eq(notes.id, noteCredentials.noteId))
      .where(
        and(
          eq(identityCredentials.organizationId, organizationId),
          isNull(identityCredentials.ownerTeamId),
          eq(notes.organizationId, organizationId),
          eq(notes.status, 'active'),
          isNotNull(notes.ownerTeamId),
          matchesTeam(notes.ownerTeamId),
        ),
      ),
  )
}

function credentialIdsAdministeredBy(organizationId: string, userId: string) {
  return union(
    db
      .select({ id: credentialAdmins.credentialId })
      .from(credentialAdmins)
      .where(eq(credentialAdmins.userId, userId)),
    db
      .select({ id: noteCredentials.credentialId })
      .from(noteCredentials)
      .innerJoin(notes, eq(notes.id, noteCredentials.noteId))
      .innerJoin(noteAdmins, eq(noteAdmins.noteId, notes.id))
      .where(
        and(eq(noteAdmins.userId, userId), eq(notes.organizationId, organizationId), eq(notes.status, 'active')),
      ),
  )
}

function scopeConditions(organizationId: string, scope: CredentialDeadlineScope): SQL[] {
  if (scope.kind === 'team') {
    return [inArray(identityCredentials.id, credentialIdsOwnedBy(organizationId, (teamId) => eq(teamId, scope.teamId)))]
  }
  if (scope.kind === 'user') {
    return [inArray(identityCredentials.id, credentialIdsAdministeredBy(organizationId, scope.userId))]
  }
  const { routedTeamIds } = scope
  if (routedTeamIds.length === 0) return []
  return [
    notInArray(
      identityCredentials.id,
      credentialIdsOwnedBy(organizationId, (teamId) => inArray(teamId, routedTeamIds)),
    ),
  ]
}

export type CredentialDeadline = {
  credentialId: string
  name: string | null
  serviceName: string
  keyTypeName: string
  deadline: Date
}

export type CredentialDeadlineGroup = { total: number; items: CredentialDeadline[] }

export type CredentialDeadlines = {
  expired: CredentialDeadlineGroup
  rotationDue: CredentialDeadlineGroup
  expiringSoon: CredentialDeadlineGroup
}

/** 期限がこの期間にあるもの（from 以上、to 未満） */
export type DeadlinePeriod = { from: Date; to: Date }

async function findGroup(
  baseConditions: SQL[],
  deadline: SQL,
  limit: number,
  period?: DeadlinePeriod,
): Promise<CredentialDeadlineGroup> {
  const conditions = period
    ? [
        ...baseConditions,
        gte(deadline, sql`${period.from.toISOString()}::timestamptz`),
        lt(deadline, sql`${period.to.toISOString()}::timestamptz`),
      ]
    : baseConditions
  const [counts, items] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(identityCredentials)
      .where(and(...conditions)),
    db
      .select({
        credentialId: identityCredentials.id,
        name: identityCredentials.name,
        serviceName: services.name,
        keyTypeName: credentialKeyTypes.name,
        deadline: sql<Date>`${deadline}`.mapWith(identityCredentials.createdAt),
      })
      .from(identityCredentials)
      .innerJoin(services, eq(identityCredentials.serviceId, services.id))
      .innerJoin(credentialKeyTypes, eq(identityCredentials.keyTypeId, credentialKeyTypes.id))
      .where(and(...conditions))
      .orderBy(deadline, identityCredentials.id)
      .limit(limit),
  ])
  return { total: counts[0]?.count ?? 0, items }
}

/** 期限が近い・過ぎた Credential を、期限の早い順に種別ごと limit 件まで返す。period を渡すと、期限がその期間のものだけにする */
export async function findCredentialDeadlines(
  organizationId: string,
  scope: CredentialDeadlineScope,
  limit: number,
  period?: DeadlinePeriod,
): Promise<CredentialDeadlines> {
  const inScope = scopeConditions(organizationId, scope)
  const [expired, rotationDue, expiringSoon] = await Promise.all([
    findGroup([...expiredConditions(organizationId), ...inScope], sql`${identityCredentials.issuerExpiresAt}`, limit, period),
    findGroup([...rotationDueConditions(organizationId), ...inScope], rotationDueAtSql, limit, period),
    // LEAST は NULL を無視するため、近づいている期限のうち早いほうになる
    findGroup(
      [...expiringSoonConditions(organizationId), ...inScope],
      sql`LEAST(${upcomingRotationDueAtSql}, ${upcomingIssuerExpiresAtSql})`,
      limit,
      period,
    ),
  ])
  return { expired, rotationDue, expiringSoon }
}
