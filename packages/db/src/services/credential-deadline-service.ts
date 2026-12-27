import { and, eq, isNull, lte, sql, type SQL } from 'drizzle-orm'
import { EXPIRING_SOON_DAYS } from '@seiton/shared'
import { db } from '../index'
import { identityCredentials } from '../schema/identity-credentials'
import { services } from '../schema/services'
import { credentialKeyTypes } from '../schema/credential-key-types'

/**
 * 期限（ローテーションの期日・発行元の有効期限）による要対応の条件。
 * Inbox（web の task-queries.ts）と Slack 通知（scanner）で同じ条件を使うため、ここに置く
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

function activeConditions(organizationId: string): SQL[] {
  return [
    eq(identityCredentials.organizationId, organizationId),
    eq(identityCredentials.status, 'active'),
  ]
}

/** ローテーション: 周期を過ぎた */
export function rotationDueConditions(organizationId: string): SQL[] {
  return [
    ...activeConditions(organizationId),
    sql`${identityCredentials.rotationPeriodDays} IS NOT NULL`,
    lte(rotationDueAtSql, sql`NOW()`),
  ]
}

/**
 * 期限が近い: ローテーションか有効期限のどちらかが近い。
 * 廃止予定のものと、発行元で失効・消失したものは、更新する必要がないため含めない
 */
export function expiringSoonConditions(organizationId: string): SQL[] {
  return [
    ...activeConditions(organizationId),
    sql`COALESCE(${upcomingRotationDueAtSql}, ${upcomingIssuerExpiresAtSql}) IS NOT NULL`,
    isNull(identityCredentials.plannedAction),
    sql`(${issuerPresentSql})`,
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

async function findGroup(conditions: SQL[], deadline: SQL, limit: number): Promise<CredentialDeadlineGroup> {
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

/** 期限が近い・過ぎた Credential を、期限の早い順に種別ごと limit 件まで返す */
export async function findCredentialDeadlines(organizationId: string, limit: number): Promise<CredentialDeadlines> {
  const [expired, rotationDue, expiringSoon] = await Promise.all([
    findGroup(expiredConditions(organizationId), sql`${identityCredentials.issuerExpiresAt}`, limit),
    findGroup(rotationDueConditions(organizationId), rotationDueAtSql, limit),
    // LEAST は NULL を無視するため、近づいている期限のうち早いほうになる
    findGroup(
      expiringSoonConditions(organizationId),
      sql`LEAST(${upcomingRotationDueAtSql}, ${upcomingIssuerExpiresAtSql})`,
      limit,
    ),
  ])
  return { expired, rotationDue, expiringSoon }
}
